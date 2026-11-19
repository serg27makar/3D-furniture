import type { FurnitureProject, Material, Part } from '../domain/types'

export const defaultMaterial: Material = {
  id: 'oak-board-18',
  name: 'Дуб натуральний',
  color: '#b9824f',
  thickness: 18,
}

export const lightFabric = Object.freeze({ id: 'fabric-light', name: 'Світла тканина', color: '#c9b9aa' })

export const materials: (Material | Omit<Material, 'thickness'>)[] = [
  defaultMaterial,
  { id: 'plywood-18', name: 'Фанера березова', color: '#d8b77b', thickness: 18 },
  { id: 'white-board-18', name: 'ДСП біла', color: '#e5e6e8', thickness: 18 },
  lightFabric,
]

export function createEmptyProject(name = 'Новий проєкт'): FurnitureProject {
  return { version: 1, name, parts: [] }
}

export function createBoard(id: string = crypto.randomUUID(), name = 'Дошка'): Part {
  return {
    id,
    name,
    kind: 'board',
    position: { x: 0, y: 20, z: 0 },
    dimensions: { width: 800, height: 40, depth: 300 },
    material: { ...defaultMaterial, thickness: 40 },
  }
}
