import { create } from 'zustand'
import { hasValidFinishedPartBounds, hasValidUnitPartBounds, validateEdgeBandingDimensions } from '../domain/edgeBanding'
import { isPartV2, migrateProject } from '../domain/migrateProject'
import { findCabinetShelfCenter, type CabinetParams } from '../domain/templates/cabinet'
import { movePart, moveUnit, resizePartFace, resizeUnit, resizeUnitFace, type PartFace, type PartSelection } from '../domain/transforms'
import type { FurnitureProject, FurnitureProjectV2, FurnitureUnit, PartV2, Position, Selection } from '../domain/types'
import { addUnit, duplicateUnit, projectEntityIds, removeUnit, reserveId } from '../domain/units'
import { isFinitePosition, validateDimensions } from '../domain/validation'
import { findSafeCorrection, type CorrectionResult } from '../geometry/autoCorrect'
import { analyzePlacement } from '../geometry/relations'
import type { FaceCandidate } from '../geometry/snapping'
import { instantiateCustomTemplate } from '../templates/customTemplates'
import type { CustomTemplate, CustomTemplateRepository } from '../templates/CustomTemplateRepository'
import { createIndexedDbRepository } from '../templates/indexedDbRepository'
import { createBoard, defaultMaterial, materials } from './factories'
import { emptyHistory, recordChange, redo, undo, type DocumentSnapshot, type History } from './history'

export type PreviewToken = symbol
export type PointerTransform = 'move' | 'resize'
type CollisionCorrectionResult = CorrectionResult
  | { kind: 'unavailable'; reason: 'stale-warning' | 'preview-active' }

interface EditorState extends DocumentSnapshot {
  error: string | null
  documentRevision: number
  discardNumericDrafts: () => void
  history: History
  faceSnap: boolean
  setFaceSnap: (enabled: boolean) => void
  preview: (DocumentSnapshot & {
    token: PreviewToken
    pointerTransform?: PointerTransform
    hasChangedGeometry: boolean
    snap?: FaceCandidate
  }) | null
  beginPreview: (pointerTransform?: PointerTransform) => PreviewToken
  commitPreview: (token: PreviewToken) => void
  cancelPreview: (token: PreviewToken) => void
  undo: () => void
  redo: () => void
  correctCollision: (warning: NonNullable<Selection>) => CollisionCorrectionResult
  loadCabinet: (params?: CabinetParams) => void
  addUnit: (templateId: string, params?: Record<string, number>) => void
  addCustomTemplate: (template: CustomTemplate) => void
  saveUnitAsTemplate: (source: string | FurnitureUnit, name: string, repository?: CustomTemplateRepository) => Promise<CustomTemplate>
  removeUnit: (unitId: string) => void
  duplicateUnit: (unitId: string) => void
  moveUnit: (unitId: string, position: Position, token?: PreviewToken, snap?: FaceCandidate) => boolean
  movePart: (selection: PartSelection, position: Position, token?: PreviewToken, snap?: FaceCandidate) => boolean
  resizePartFace: (selection: PartSelection, face: PartFace, delta: number, token?: PreviewToken, snap?: FaceCandidate) => boolean
  resizeUnitFace: (unitId: string, face: PartFace, delta: number, token?: PreviewToken, snap?: FaceCandidate) => boolean
  resizeUnit: (unitId: string, params: Record<string, number>, token?: PreviewToken) => void
  newProject: () => void
  addBoard: () => void
  addShelf: () => void
  selectUnit: (unitId: string | null) => void
  selectPart: (id: string | null, unitId?: string) => void
  updateSelected: (patch: Partial<Omit<PartV2, 'id' | 'role'>>, token?: PreviewToken) => void
  deleteSelected: () => void
  setSelectedMaterial: (materialId: string) => void
  replaceProject: (project: FurnitureProject | FurnitureProjectV2) => void
  setError: (error: string | null) => void
}

function emptyProject(): FurnitureProjectV2 {
  return { version: 2, name: 'Новий проєкт', units: [], looseParts: [] }
}

function getParts(project: FurnitureProjectV2, unitId?: string): PartV2[] {
  return unitId === undefined ? project.looseParts : project.units.find((unit) => unit.id === unitId)?.parts ?? []
}

export function getSelectedPart(project: FurnitureProjectV2, selection: Selection): PartV2 | undefined {
  if (selection?.type === 'part') {
    return getParts(project, selection.unitId).find((part) => part.id === selection.partId)
  }
}

function replaceParts(project: FurnitureProjectV2, parts: PartV2[], unitId?: string): FurnitureProjectV2 {
  if (unitId === undefined) return { ...project, looseParts: parts }
  return {
    ...project,
    units: project.units.map((unit) => {
      if (unit.id !== unitId) return unit
      const params = unit.templateId === 'cabinet'
        ? { ...unit.params, shelfCount: parts.filter((part) => part.kind === 'shelf').length }
        : unit.params
      return { ...unit, params, parts }
    }),
  }
}

function selectionForUnit(unit: FurnitureUnit): Selection {
  return { type: 'unit', unitId: unit.id }
}

function snapshot({ project, selection, collisionSelections }: DocumentSnapshot): DocumentSnapshot {
  return { project, selection, collisionSelections }
}

function unresolvedCollisions(
  project: FurnitureProjectV2, tracked: DocumentSnapshot['collisionSelections'], latest: Selection = null,
): DocumentSnapshot['collisionSelections'] {
  // The most recent unresolved pointer commit supplies the notice and its highlighted region.
  const candidates = latest ? [latest, ...tracked.filter((selection) =>
    selection.unitId !== latest.unitId || selection.type !== latest.type
    || (selection.type === 'part' && latest.type === 'part' && selection.partId !== latest.partId))] : tracked
  const unresolved = candidates.filter((selection) =>
    analyzePlacement(project, selection).some(({ relation }) => relation.kind === 'interference'))
  return unresolved.length === candidates.length ? candidates : unresolved
}

function revisionAfterEdit(state: EditorState, committedChange = false): number {
  // Ending pointer ownership invalidates pending property text even after a canceled or zero-distance drag.
  return state.documentRevision + Number(committedChange || state.preview?.pointerTransform !== undefined)
}

function resetDocument(state: EditorState, project: FurnitureProjectV2): Partial<EditorState> {
  return {
    project,
    selection: null,
    error: null,
    documentRevision: state.documentRevision + 1,
    history: emptyHistory,
    preview: null,
    collisionSelections: [],
  }
}

function validateEditedBounds(previous: FurnitureProjectV2, project: FurnitureProjectV2): void {
  const badLoosePart = project.looseParts.some((part, index) =>
    part !== previous.looseParts[index] && !hasValidFinishedPartBounds(part))
  const badUnitPart = project.units.some((unit, index) =>
    unit !== previous.units[index] && !hasValidUnitPartBounds(unit))
  if (badLoosePart || badUnitPart) throw new Error('Положення або габарити деталі поза допустимим діапазоном')
}

export const useEditorStore = create<EditorState>((set, get) => {
  const templateRepository = createIndexedDbRepository()
  const perform = (
    command: (state: EditorState) => Partial<DocumentSnapshot>,
    errorMessage: string,
    token?: PreviewToken,
    snap?: FaceCandidate,
  ) => {
    let accepted = false
    set((state) => {
      if (token !== undefined && token !== state.preview?.token) return state
      try {
        // Frames and unrelated edits start from committed geometry. Only the owner can replace the draft.
        const before = snapshot(state.preview ?? state)
        const update = command(state.preview ? { ...state, ...before } : state)
        const project = update.project ?? before.project
        if (project !== before.project) validateEditedBounds(before.project, project)
        if (token !== undefined) {
          accepted = true
          const preview = state.preview
          return {
            project, error: null,
            preview: preview?.pointerTransform
              ? { ...preview, snap, hasChangedGeometry: preview.hasChangedGeometry || project !== before.project }
              : preview,
          }
        }

        const selection = update.selection === undefined ? before.selection : update.selection
        const collisionSelections = project === before.project ? before.collisionSelections
          : unresolvedCollisions(project, before.collisionSelections)
        const after = { project, selection, collisionSelections }
        const history = recordChange(state.history, before, after)
        accepted = true
        return {
          ...after, error: null, preview: null, history,
          documentRevision: revisionAfterEdit(state, history !== state.history),
        }
      } catch (error) {
        // Keep the last valid geometry and viewport layout during a resize overshoot.
        if (token !== undefined && state.preview?.pointerTransform === 'resize') return state
        return { error: error instanceof Error ? error.message : errorMessage }
      }
    })
    return accepted
  }

  const navigateHistory = (direction: typeof undo) => set((state) => {
    const result = direction(state.history)
    const restored = result?.snapshot ?? state.preview
    if (!restored) return state
    return {
      ...snapshot(restored),
      history: result?.history ?? state.history,
      preview: null,
      error: null,
      documentRevision: revisionAfterEdit(state, result !== undefined),
    }
  })

  const select = (resolve: (project: FurnitureProjectV2) => Selection) => set((state) => {
    const before = snapshot(state.preview ?? state)
    return {
      ...before, selection: resolve(before.project), preview: null,
      documentRevision: revisionAfterEdit(state),
    }
  })

  const appendUnit = (
    command: (project: FurnitureProjectV2) => FurnitureProjectV2,
    selectAdded: (unit: FurnitureUnit) => Selection = selectionForUnit,
  ) => perform(({ project: current }) => {
    const project = command(current)
    if (project === current) return {}
    return { project, selection: selectAdded(project.units[project.units.length - 1]) }
  }, 'Не вдалося додати меблі')

  return {
    project: emptyProject(),
    selection: null,
    error: null,
    documentRevision: 0,
    discardNumericDrafts: () => set(({ documentRevision }) => ({ documentRevision: documentRevision + 1 })),
    history: emptyHistory,
    faceSnap: true,
    setFaceSnap: (faceSnap) => set({ faceSnap }),
    collisionSelections: [],
    preview: null,
    beginPreview: (pointerTransform) => {
      const token = Symbol()
      set((state) => {
        const before = snapshot(state.preview ?? state)
        return {
          ...before, preview: { ...before, token, pointerTransform, hasChangedGeometry: false },
          documentRevision: revisionAfterEdit(state),
        }
      })
      return token
    },
    commitPreview: (token) => set((state) => {
      if (!state.preview || state.preview.token !== token) return state
      const before = snapshot(state.preview)
      const { project, selection } = state
      const changed = project !== before.project
      const { hasChangedGeometry } = state.preview
      const collisionSelections = changed || hasChangedGeometry
        ? unresolvedCollisions(project, before.collisionSelections, hasChangedGeometry ? selection : null)
        : before.collisionSelections
      const history = recordChange(state.history, before, { project, selection, collisionSelections })
      return {
        history, preview: null,
        collisionSelections,
        documentRevision: revisionAfterEdit(state, changed),
      }
    }),
    cancelPreview: (token) => set((state) => state.preview && state.preview.token === token
      ? {
        ...snapshot(state.preview), preview: null, error: null,
        documentRevision: revisionAfterEdit(state),
      }
      : state),
    undo: () => navigateHistory(undo),
    redo: () => navigateHistory(redo),
    correctCollision: (warning) => {
      const state = get()
      if (state.preview) return { kind: 'unavailable', reason: 'preview-active' }
      // A stale click must never apply to another selection that has taken the notice's place.
      if (warning !== state.collisionSelections[0]) return { kind: 'unavailable', reason: 'stale-warning' }

      const result = findSafeCorrection(warning, state.project)
      if (result.kind === 'safe') {
        const accepted = perform(() => ({ project: result.project }), 'Не вдалося виправити положення')
        if (!accepted) return { kind: 'unavailable', reason: 'no-safe-position' }
      } else if (result.reason === 'no-interference') {
        set({ collisionSelections: unresolvedCollisions(state.project, state.collisionSelections) })
      }
      return result
    },
    loadCabinet: (params) => appendUnit(
      (project) => addUnit(project, 'cabinet', params && { ...params }),
      // Retain shelf-first selection for legacy loadCabinet callers.
      (unit) => {
        const shelf = unit.parts.find((part) => part.kind === 'shelf')
        return shelf ? { type: 'part', unitId: unit.id, partId: shelf.id } : selectionForUnit(unit)
      },
    ),
    addUnit: (templateId, params) => appendUnit((project) => addUnit(project, templateId, params)),
    addCustomTemplate: (template) => appendUnit((project) => instantiateCustomTemplate(project, template)),
    saveUnitAsTemplate: async (source, name, repository = templateRepository) => {
      // An open or retried dialog holds its committed unit even if a different project reuses the ID.
      const { project, preview } = get()
      const unit = typeof source === 'string'
        ? (preview?.project ?? project).units.find(({ id }) => id === source)
        : source
      if (!unit) throw new Error('Меблеву одиницю не знайдено')
      return repository.saveSnapshot(name, unit)
    },
    duplicateUnit: (unitId) => appendUnit((project) => duplicateUnit(project, unitId)),
    removeUnit: (unitId) => perform(({ project, selection }) => ({
      project: removeUnit(project, unitId),
      selection: selection?.unitId === unitId ? null : selection,
    }), 'Не вдалося видалити меблі'),
    moveUnit: (unitId, position, token, snap) => perform(
      ({ project }) => ({ project: moveUnit(project, unitId, position) }),
      'Не вдалося перемістити меблі', token, snap,
    ),
    movePart: (selection, position, token, snap) => perform(
      ({ project }) => ({ project: movePart(project, selection, position) }),
      'Не вдалося перемістити деталь', token, snap,
    ),
    resizePartFace: (selection, face, delta, token, snap) => perform(
      ({ project }) => ({ project: resizePartFace(project, selection, face, delta) }),
      'Не вдалося змінити розміри деталі', token, snap,
    ),
    resizeUnitFace: (unitId, face, delta, token, snap) => perform(
      ({ project }) => ({ project: resizeUnitFace(project, unitId, face, delta) }),
      'Не вдалося змінити габарити', token, snap,
    ),
    resizeUnit: (unitId, params, token) => perform(
      ({ project }) => ({ project: resizeUnit(project, unitId, params) }),
      'Не вдалося змінити габарити', token,
    ),
    newProject: () => set((state) => resetDocument(state, emptyProject())),
    addBoard: () => perform(({ project }) => {
      const { position, ...board } = createBoard()
      const id = reserveId(projectEntityIds(project), board.id)
      const part: PartV2 = {
        ...board, id, role: 'board', localPosition: position, thicknessAxis: 'y',
        edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
      }
      return {
        project: { ...project, looseParts: [...project.looseParts, part] },
        selection: { type: 'part', partId: part.id },
      }
    }, 'Не вдалося додати дошку'),
    addShelf: () => perform(({ project, selection }) => {
      const cabinets = project.units.filter((unit) => unit.templateId === 'cabinet')
      const cabinet = cabinets.find((unit) => unit.id === selection?.unitId) ?? cabinets.at(-1)
      const left = cabinet?.parts.find((part) => part.role === 'left')
      const right = cabinet?.parts.find((part) => part.role === 'right')
      if (!cabinet || !left || !right) throw new Error('Спочатку створіть тумбочку з боковинами')
      const shelves = cabinet.parts.filter((part) => part.kind === 'shelf')
      const thickness = left.material.thickness
      const nextNumber = shelves.reduce((last, part) => Math.max(last, Number(part.role.match(/^shelf-(\d+)$/)?.[1] ?? 0)), 0) + 1
      const role = `shelf-${nextNumber}`
      const id = reserveId(projectEntityIds(project), `${cabinet.id}-${role}`)
      const part: PartV2 = {
        id, role,
        name: `Полиця ${nextNumber}`,
        kind: 'shelf',
        localPosition: {
          x: (right.localPosition.x + left.localPosition.x) / 2,
          y: 0,
          z: left.localPosition.z + thickness / 2,
        },
        dimensions: {
          width: Math.abs(right.localPosition.x - left.localPosition.x) - thickness,
          height: thickness,
          depth: left.dimensions.depth - thickness,
        },
        thicknessAxis: 'y',
        material: { ...defaultMaterial, thickness },
        edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
      }
      const y = findCabinetShelfCenter(project, cabinet, part, left, right)
      if (y === undefined || !validateDimensions(part.dimensions).ok || !isFinitePosition({ ...part.localPosition, y })) {
        throw new Error('Недостатньо місця для додавання полиці')
      }
      part.localPosition.y = y
      return {
        project: replaceParts(project, [...cabinet.parts, part], cabinet.id),
        selection: { type: 'part', unitId: cabinet.id, partId: id },
      }
    }, 'Не вдалося додати полицю'),
    selectUnit: (unitId) => select((project) =>
      unitId !== null && project.units.some((unit) => unit.id === unitId) ? { type: 'unit', unitId } : null,
    ),
    selectPart: (partId, unitId) => select((project) => {
      if (partId === null || !getParts(project, unitId).some((part) => part.id === partId)) return null
      return unitId === undefined ? { type: 'part', partId } : { type: 'part', unitId, partId }
    }),
    updateSelected: (patch, token) => perform(({ project, selection }) => {
      const current = getSelectedPart(project, selection)
      if (!current || selection?.type !== 'part') return {}
      const updated = structuredClone({ ...current, ...patch, id: current.id, role: current.role })
      if (!isPartV2(updated)) {
        if (patch.edgeBanding && Array.isArray(patch.edgeBanding.sides)) {
          const banding = validateEdgeBandingDimensions(updated)
          if (!banding.ok) throw new Error(banding.message)
        }
        throw new Error('Некоректні параметри деталі')
      }
      const parts = getParts(project, selection.unitId).map((part) => part.id === current.id ? updated : part)
      return { project: replaceParts(project, parts, selection.unitId) }
    }, 'Некоректне значення', token),
    deleteSelected: () => perform(({ project, selection }) => {
      if (!selection) return {}
      if (selection.type === 'unit') return { project: removeUnit(project, selection.unitId), selection: null }
      const parts = getParts(project, selection.unitId).filter((part) => part.id !== selection.partId)
      return { project: replaceParts(project, parts, selection.unitId), selection: null }
    }, 'Не вдалося видалити вибраний об’єкт'),
    setSelectedMaterial: (materialId) => {
      const { selection, updateSelected } = get()
      if (selection?.type !== 'part') return
      const material = materials.find((candidate) => candidate.id === materialId)
      if (!material) return set({ error: 'Матеріал не знайдено' })
      updateSelected({ material })
    },
    replaceProject: (project) => set((state) => {
      try {
        return resetDocument(state, migrateProject(project))
      } catch (error) {
        return { error: error instanceof Error ? error.message : 'Не вдалося відкрити проєкт' }
      }
    }),
    setError: (error) => set({ error }),
  }
})
