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
  texture?: MaterialTexture
}

export type MaterialTexture = {
  kind: 'builtin' | 'custom'
  id: string
  tileMm: number
  rotationDeg?: number
  dataUrl?: string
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
export interface RotationEdge {
  axis: Axis
  first: 'min' | 'max'
  second: 'min' | 'max'
}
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
  rotationEdge?: RotationEdge
  edgeRotationAngle?: number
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
  facadeModules?: CabinetFacadeModule[]
}

export type CabinetFacadeKind = 'drawer-stack' | 'hinged-single' | 'hinged-double' | 'sliding' | 'horizontal-lift'

export interface CabinetOpening {
  id: string
  minY: number
  maxY: number
}

export interface CabinetFacadeModule {
  id: string
  kind: CabinetFacadeKind
  opening: CabinetOpening
  count: number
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
