import { create } from 'zustand'
import { hasRepresentableFinishedPartBounds, hasValidFinishedPartBounds, hasValidUnitPartBounds, validateEdgeBandingDimensions } from '../domain/edgeBanding'
import { isPartV2, migrateProject } from '../domain/migrateProject'
import { changePartPivot, sameRotationEdge } from '../domain/rotation'
import { createCabinetShelf, type CabinetParams } from '../domain/templates/cabinet'
import { movePart, moveUnit, resizePartFace, resizeUnit, resizeUnitFace, type PartFace, type PartSelection } from '../domain/transforms'
import type { CabinetFacadeKind, CabinetOpening, FurnitureProject, FurnitureProjectV2, FurnitureUnit, MaterialTexture, PartV2, Position, RotationEdge, Selection } from '../domain/types'
import { generateCabinetFacadeParts } from '../domain/templates/cabinetFacades'
import { addUnit, duplicateUnit, projectEntityIds, removeUnit, reserveId } from '../domain/units'
import { findSafeCorrection, type CorrectionResult } from '../geometry/autoCorrect'
import { partAabb } from '../geometry/aabb'
import { analyzePlacement } from '../geometry/relations'
import type { FaceCandidate } from '../geometry/snapping'
import { instantiateCustomTemplate } from '../templates/customTemplates'
import type { CustomTemplate, CustomTemplateRepository } from '../templates/CustomTemplateRepository'
import { createIndexedDbRepository } from '../templates/indexedDbRepository'
import { partDimensions } from './dimensionLabels'
import { createBoard, materials } from './factories'
import { emptyHistory, recordChange, redo, undo, type DocumentSnapshot, type History } from './history'

export type PreviewToken = symbol
export type PointerTransform = 'move' | 'resize' | 'rotate'
type CollisionCorrectionResult = CorrectionResult
  | { kind: 'unavailable'; reason: 'stale-warning' | 'preview-active' }

interface EditorState extends DocumentSnapshot {
  rotationEdgeHover?: { partId: string; edge: RotationEdge }
  setRotationEdgeHover: (hover?: { partId: string; edge: RotationEdge }) => void
  selectedParts: readonly PartSelection[]
  togglePart: (id: string, unitId?: string) => void
  transformGroup: (transform: (project: FurnitureProjectV2, parts: readonly PartSelection[]) => FurnitureProjectV2, token?: PreviewToken) => boolean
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
  duplicateSelectedPart: () => void
  moveUnit: (unitId: string, position: Position, token?: PreviewToken, snap?: FaceCandidate) => boolean
  movePart: (selection: PartSelection, position: Position, token?: PreviewToken, snap?: FaceCandidate) => boolean
  resizePartFace: (selection: PartSelection, face: PartFace, delta: number, token?: PreviewToken, snap?: FaceCandidate) => boolean
  resizeUnitFace: (unitId: string, face: PartFace, delta: number, token?: PreviewToken, snap?: FaceCandidate) => boolean
  resizeUnit: (unitId: string, params: Record<string, number>, token?: PreviewToken) => void
  newProject: () => void
  addBoard: () => void
  addShelf: () => void
  addCabinetShelves: (unitId: string, count: number) => void
  addCabinetFacade: (kind: CabinetFacadeKind, opening: CabinetOpening, count: number) => void
  removeCabinetFacade: (unitId: string, moduleId: string) => void
  selectUnit: (unitId: string | null) => void
  selectPart: (id: string | null, unitId?: string) => void
  updateSelected: (patch: Partial<Omit<PartV2, 'id' | 'role' | 'materialThicknessOverride'>>, token?: PreviewToken) => boolean
  setSelectedRotationEdge: (edge?: RotationEdge) => boolean
  deleteSelected: () => void
  setSelectedMaterial: (materialId: string) => void
  setSelectedTexture: (texture?: MaterialTexture, expectedPartId?: string) => void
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
    selectedParts: [],
    error: null,
    documentRevision: state.documentRevision + 1,
    history: emptyHistory,
    preview: null,
    collisionSelections: [],
  }
}

function positionChanged(previous: Position, next: Position): boolean {
  return previous.x !== next.x || previous.y !== next.y || previous.z !== next.z
}

function partMoved(previous: PartV2 | undefined, next: PartV2): boolean {
  return previous?.id === next.id && positionChanged(previous.localPosition, next.localPosition)
}

function validateEditedBounds(previous: FurnitureProjectV2, project: FurnitureProjectV2): void {
  for (const part of project.looseParts) if (part.rotation) partAabb(part)
  for (const unit of project.units) for (const part of unit.parts) if (part.rotation) partAabb(part, unit.position)
  const badLoosePart = project.looseParts.some((part, index) => {
    const before = previous.looseParts[index]
    return part !== before && (!hasValidFinishedPartBounds(part)
      || (partMoved(before, part) && !hasRepresentableFinishedPartBounds(part)))
  })
  const badUnitPart = project.units.some((unit, index) => {
    const before = previous.units[index]
    if (unit === before) return false
    if (!hasValidUnitPartBounds(unit)) return true
    if (before?.id !== unit.id) return false
    const ownerMoved = positionChanged(before.position, unit.position)
    return unit.parts.some((part, partIndex) => (ownerMoved || partMoved(before.parts[partIndex], part))
      && !hasRepresentableFinishedPartBounds(part, unit.position))
  })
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
        const latestSelection = update.selection === undefined ? null : update.selection
        const collisionSelections = project === before.project ? before.collisionSelections
          : unresolvedCollisions(project, before.collisionSelections, latestSelection)
        const after = { project, selection, collisionSelections }
        const history = recordChange(state.history, before, after)
        accepted = true
        return {
          ...after, error: null, preview: null, history,
          selectedParts: update.selection === undefined ? state.selectedParts : selection?.type === 'part' ? [selection] : [],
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
    const restoredSelection = restored.selection
    return {
      ...snapshot(restored),
      selectedParts: restoredSelection?.type === 'part' && state.selectedParts.some((part) => part.partId === restoredSelection.partId && part.unitId === restoredSelection.unitId)
        ? state.selectedParts.filter((part) => getSelectedPart(restored.project, part))
        : restored.selection?.type === 'part' ? [restored.selection] : [],
      history: result?.history ?? state.history,
      preview: null,
      error: null,
      documentRevision: revisionAfterEdit(state, result !== undefined),
    }
  })

  const select = (resolve: (project: FurnitureProjectV2) => Selection) => set((state) => {
    const before = snapshot(state.preview ?? state)
    const selection = resolve(before.project)
    return {
      ...before, selection, selectedParts: selection?.type === 'part' ? [selection] : [], preview: null,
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
    rotationEdgeHover: undefined,
    setRotationEdgeHover: (rotationEdgeHover) => set({ rotationEdgeHover }),
    selection: null,
    selectedParts: [],
    togglePart: (partId, unitId) => set((state) => {
      const before = snapshot(state.preview ?? state)
      if (!getParts(before.project, unitId).some((part) => part.id === partId)) return state
      const selectedParts = state.selectedParts.filter((item) => item.partId !== partId || item.unitId !== unitId)
      if (selectedParts.length === state.selectedParts.length) selectedParts.push({ type: 'part', partId, ...(unitId === undefined ? {} : { unitId }) })
      return { ...before, selectedParts, selection: selectedParts.at(-1) ?? null, preview: null, documentRevision: revisionAfterEdit(state) }
    }),
    transformGroup: (transform, token) => perform((state) => ({
      project: transform(token === undefined ? state.project : state.preview?.project ?? state.project, state.selectedParts),
    }), 'Не вдалося змінити групу деталей', token),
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
      const tracked = state.selectedParts.length > 1 ? [...state.selectedParts, ...before.collisionSelections] : before.collisionSelections
      const collisionSelections = changed || hasChangedGeometry
        ? unresolvedCollisions(project, tracked, hasChangedGeometry ? selection : null)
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
    duplicateSelectedPart: () => perform(({ project, selection }) => {
      const source = getSelectedPart(project, selection)
      if (!source || selection?.type !== 'part') return {}
      const parts = getParts(project, selection.unitId)
      const id = reserveId(projectEntityIds(project), crypto.randomUUID())
      const role = reserveId(new Set(parts.map((part) => part.role)), `custom-${source.kind}`)
      const names = new Set(parts.map((part) => part.name))
      const base = `${source.name} (копія)`
      let name = base
      for (let index = 2; names.has(name); index += 1) name = `${base} ${index}`
      const copy = { ...structuredClone(source), id, role, name }
      return {
        project: replaceParts(project, [...parts, copy], selection.unitId),
        selection: { ...selection, partId: id },
      }
    }, 'Не вдалося дублювати деталь'),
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
      if (selection && selection.unitId === undefined) {
        throw new Error('Зараз вибрано окрему деталь. Для полиці виберіть меблеву одиницю або її деталь')
      }
      // The most recently added built-in cabinet is the default only with an empty selection.
      const cabinet = selection
        ? project.units.find(({ id }) => id === selection.unitId)
        : project.units.filter(({ templateId }) => templateId === 'cabinet').at(-1)
      if (!cabinet) throw new Error('Для полиці виберіть меблі з боковинами або створіть тумбочку')
      const nextNumber = cabinet.parts.reduce((last, part) => {
        const number = Number(part.role.match(/^shelf-(\d+)$/)?.[1])
        return Number.isSafeInteger(number) ? Math.max(last, number) : last
      }, 0) + 1
      const shelf = createCabinetShelf(project, cabinet, nextNumber)
      const id = reserveId(projectEntityIds(project), `${cabinet.id}-${shelf.role}`)
      return {
        project: replaceParts(project, [...cabinet.parts, { ...shelf, id }], cabinet.id),
        selection: { type: 'part', unitId: cabinet.id, partId: id },
      }
    }, 'Не вдалося додати полицю'),
    addCabinetShelves: (unitId, count) => perform(({ project }) => {
      if (!Number.isSafeInteger(count) || count < 1 || count > 10) {
        throw new Error('Вкажіть цілу кількість полиць від 1 до 10')
      }
      let nextProject = project
      let cabinet = nextProject.units.find(({ id }) => id === unitId)
      if (!cabinet) throw new Error('Виберіть меблеву одиницю для полиць')

      let lastShelfId = ''
      for (let index = 0; index < count; index += 1) {
        const nextNumber = cabinet.parts.reduce((last, part) => {
          const number = Number(part.role.match(/^shelf-(\d+)$/)?.[1])
          return Number.isSafeInteger(number) ? Math.max(last, number) : last
        }, 0) + 1
        const shelf = createCabinetShelf(nextProject, cabinet, nextNumber)
        lastShelfId = reserveId(projectEntityIds(nextProject), `${cabinet.id}-${shelf.role}`)
        nextProject = replaceParts(nextProject, [...cabinet.parts, { ...shelf, id: lastShelfId }], cabinet.id)
        cabinet = nextProject.units.find(({ id }) => id === unitId)
        if (!cabinet) throw new Error('Меблева одиниця більше недоступна')
      }
      return { project: nextProject, selection: { type: 'part', unitId, partId: lastShelfId } }
    }, 'Не вдалося додати полиці'),
    addCabinetFacade: (kind, opening, count) => perform(({ project, selection }) => {
      const unitId = selection?.unitId
      const cabinet = project.units.find((unit) => unit.id === unitId)
      if (!cabinet || cabinet.templateId !== 'cabinet') throw new Error('Спочатку виберіть тумбочку або шафу')
      if ((cabinet.facadeModules ?? []).some((module) => module.opening.id === opening.id)) {
        throw new Error('У цьому отворі вже є фасад. Спочатку видаліть його')
      }
      const ids = projectEntityIds(project)
      const id = reserveId(ids, `facade-${kind}`)
      const module = { id, kind, opening: { ...opening }, count }
      const generated = generateCabinetFacadeParts(cabinet, module)
      const parts = generated.map((part) => ({ ...part, id: reserveId(ids, `${cabinet.id}-${part.role}`) }))
      const units = project.units.map((unit) => unit.id === cabinet.id
        ? { ...unit, facadeModules: [...(unit.facadeModules ?? []), module], parts: [...unit.parts, ...parts] }
        : unit)
      return { project: { ...project, units }, selection: { type: 'unit', unitId: cabinet.id } }
    }, 'Не вдалося додати фасад'),
    removeCabinetFacade: (unitId, moduleId) => perform(({ project }) => {
      const cabinet = project.units.find((unit) => unit.id === unitId)
      if (!cabinet || cabinet.templateId !== 'cabinet') return {}
      const modules = cabinet.facadeModules ?? []
      if (!modules.some((module) => module.id === moduleId)) return {}
      const prefix = `facade-${moduleId}-`
      const updated = {
        ...cabinet,
        facadeModules: modules.filter((module) => module.id !== moduleId),
        parts: cabinet.parts.filter((part) => !part.role.startsWith(prefix)),
      }
      return {
        project: { ...project, units: project.units.map((unit) => unit.id === unitId ? updated : unit) },
        selection: { type: 'unit', unitId },
      }
    }, 'Не вдалося видалити фасад'),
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
      if (patch.material && project.units.some(({ id, templateId }) => id === selection.unitId && templateId === 'corner-bench')) {
        updated.materialThicknessOverride = true
      }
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
    setSelectedRotationEdge: (edge) => {
      const { project, selection, updateSelected } = get()
      const current = getSelectedPart(project, selection)
      if (!current || sameRotationEdge(current.rotationEdge, edge)) return false
      const next = changePartPivot(current, edge)
      return updateSelected({ rotationEdge: next.rotationEdge, edgeRotationAngle: next.edgeRotationAngle,
        rotation: next.rotation, localPosition: next.localPosition })
    },
    deleteSelected: () => perform(({ project, selection }) => {
      if (!selection) return {}
      if (selection.type === 'unit') return { project: removeUnit(project, selection.unitId), selection: null }
      const parts = getParts(project, selection.unitId).filter((part) => part.id !== selection.partId)
      return { project: replaceParts(project, parts, selection.unitId), selection: null }
    }, 'Не вдалося видалити вибраний об’єкт'),
    setSelectedMaterial: (materialId) => {
      const { project, preview, selection, updateSelected } = get()
      const selected = getSelectedPart(preview?.project ?? project, selection)
      if (!selected) return
      const material = materials.find((candidate) => candidate.id === materialId)
      if (!material) return set({ error: 'Матеріал не знайдено' })
      const thickness = 'thickness' in material ? material.thickness : selected.dimensions[partDimensions[selected.thicknessAxis].key]
      updateSelected({ material: { ...material, thickness, ...(selected.material.texture && { texture: selected.material.texture }) } })
    },
    setSelectedTexture: (texture, expectedPartId) => {
      const { project, preview, selection, updateSelected } = get()
      const selected = getSelectedPart(preview?.project ?? project, selection)
      if (!selected || (expectedPartId && selected.id !== expectedPartId)) return
      updateSelected({ material: { ...selected.material, ...(texture ? { texture: { ...texture } } : { texture: undefined }) } })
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
