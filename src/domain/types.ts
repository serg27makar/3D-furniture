export interface Dimensions {
  width: number
  height: number
  depth: number
}

export interface Position {
  x: number
  y: number
  z: number
}

export interface Material {
  id: string
  name: string
  color: string
  thickness: number
}

export interface Part {
  id: string
  name: string
  kind: 'panel' | 'shelf' | 'board' | 'back'
  position: Position
  dimensions: Dimensions
  material: Material
}

export interface FurnitureProject {
  version: 1
  name: string
  parts: Part[]
}

export type ValidationResult = { ok: true } | { ok: false; message: string }
