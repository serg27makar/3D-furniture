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

export type Axis = keyof Position
export type EdgeBandingSide = 'minU' | 'maxU' | 'minV' | 'maxV'

export interface EdgeBanding {
  sides: EdgeBandingSide[]
  thickness: number
  includedInFinishedSize: boolean
}

export interface PartV2 extends Omit<Part, 'position'> {
  role: string
  localPosition: Position
  rotation?: Position
  thicknessAxis: Axis
  edgeBanding: EdgeBanding
  materialThicknessOverride?: true
}

export interface FurnitureUnit {
  id: string
  name: string
  templateId: string
  templateVersion: number
  position: Position
  params: Record<string, number>
  parts: PartV2[]
}

export interface FurnitureProjectV2 {
  version: 2
  name: string
  units: FurnitureUnit[]
  looseParts: PartV2[]
}

export type Selection = null
  | { type: 'unit'; unitId: string }
  | { type: 'part'; unitId?: string; partId: string }
