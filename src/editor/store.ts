import { create } from 'zustand'
import type { FurnitureProject, Part } from '../domain/types'
import { createCabinetTemplate, type CabinetParams } from '../domain/templates/cabinet'
import { addPart, removePart, updatePart } from './commands'
import { createBoard, createEmptyProject, defaultMaterial, materials } from './factories'

interface EditorState {
  project: FurnitureProject
  selectedPartId: string | null
  error: string | null
  documentRevision: number
  loadCabinet: (params?: CabinetParams) => void
  newProject: () => void
  addBoard: () => void
  addShelf: () => void
  selectPart: (id: string | null) => void
  updateSelected: (patch: Partial<Omit<Part, 'id'>>) => void
  deleteSelected: () => void
  setSelectedMaterial: (materialId: string) => void
  replaceProject: (project: FurnitureProject) => void
  setError: (error: string | null) => void
}

export const useEditorStore = create<EditorState>((set, get) => ({
  project: createEmptyProject(),
  selectedPartId: null,
  error: null,
  documentRevision: 0,
  loadCabinet: (params = { width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 }) => set((state) => ({
    project: createCabinetTemplate(params),
    selectedPartId: 'cabinet-shelf-1',
    error: null,
    documentRevision: state.documentRevision + 1,
  })),
  newProject: () => set((state) => ({ project: createEmptyProject(), selectedPartId: null, error: null, documentRevision: state.documentRevision + 1 })),
  addBoard: () => {
    const part = createBoard()
    set((state) => ({ project: addPart(state.project, part), selectedPartId: part.id, error: null }))
  },
  addShelf: () => {
    const state = get()
    const sides = state.project.parts.filter((part) => part.id === 'cabinet-left' || part.id === 'cabinet-right')
    if (sides.length < 2) return set({ error: 'Спочатку створіть тумбочку' })
    const shelves = state.project.parts.filter((part) => part.kind === 'shelf')
    const side = sides[0]
    const thickness = side.material.thickness
    const nextNumber = Math.max(0, ...shelves.map((part) => Number(part.id.match(/(\d+)$/)?.[1] ?? 0))) + 1
    const shelfDepth = side.dimensions.depth - thickness
    if (shelfDepth <= 0) return set({ error: 'Недостатня глибина для додавання полиці' })
    const part: Part = {
      id: `cabinet-shelf-${nextNumber}`,
      name: `Полиця ${nextNumber}`,
      kind: 'shelf',
      position: { x: 0, y: side.dimensions.height * (shelves.length + 1) / (shelves.length + 2), z: 0 },
      dimensions: { width: Math.abs(sides[1].position.x - sides[0].position.x) - thickness, height: thickness, depth: shelfDepth },
      material: { ...defaultMaterial, thickness },
    }
    try {
      set({ project: addPart(state.project, part), selectedPartId: part.id, error: null })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Не вдалося додати полицю' })
    }
  },
  selectPart: (id) => set({ selectedPartId: id }),
  updateSelected: (patch) => {
    const state = get()
    if (!state.selectedPartId) return
    try {
      set({ project: updatePart(state.project, state.selectedPartId, patch), error: null })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Некоректне значення' })
    }
  },
  deleteSelected: () => {
    const state = get()
    if (!state.selectedPartId) return
    set({ project: removePart(state.project, state.selectedPartId), selectedPartId: null })
  },
  setSelectedMaterial: (materialId) => {
    const state = get()
    if (!state.selectedPartId) return
    const material = materials.find((candidate) => candidate.id === materialId)
    if (!material) return set({ error: 'Матеріал не знайдено' })
    set({ project: updatePart(state.project, state.selectedPartId, { material: { ...material } }), error: null })
  },
  replaceProject: (project) => set((state) => ({ project, selectedPartId: null, error: null, documentRevision: state.documentRevision + 1 })),
  setError: (error) => set({ error }),
}))
