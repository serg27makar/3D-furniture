import type { FurnitureProjectV2, FurnitureUnit, PartV2, Position } from '../domain/types'

export const at = (x: number, y: number, z: number): Position => ({ x, y, z })

export const box = (x: [number, number], y: [number, number], z: [number, number]) => ({
  min: at(x[0], y[0], z[0]), max: at(x[1], y[1], z[1]),
})

export const board = (id: string, position: Position, width: number, height: number, depth: number): PartV2 => ({
  id, role: id, name: id, kind: 'board', thicknessAxis: 'y', localPosition: position,
  dimensions: { width, height, depth },
  material: { id: 'board', name: 'Board', thickness: height, color: '#888888' },
  edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
})

export const unit = (id: string, position: Position, parts: PartV2[]): FurnitureUnit => ({
  id, name: id, templateId: 'cabinet', templateVersion: 1, position, parts, params: {},
})

export const project = (looseParts: PartV2[] = [], units: FurnitureUnit[] = []): FurnitureProjectV2 => ({
  version: 2, name: 'Geometry fixture', units, looseParts,
})

export const pickPart = (partId: string, unitId?: string) => ({
  type: 'part' as const, partId, ...(unitId === undefined ? {} : { unitId }),
})

export const pickUnit = (unitId: string) => ({ type: 'unit' as const, unitId })

export function bandingOverflowFixtures() {
  const loose = board('Loose', at(1e308, 20, 0), 800, 40, 300)
  loose.edgeBanding.sides = ['maxU']
  const child = board('Child', at(5e307, 20, 0), 800, 40, 300)
  child.edgeBanding.sides = ['maxU']
  const owner = unit('Large unit', at(1e308, 0, 0), [child])
  return [
    { name: 'loose part', initialProject: project([loose]), part: loose, owner: undefined, invalidThickness: 1e308 },
    { name: 'translated unit part', initialProject: project([], [owner]), part: child, owner, invalidThickness: 4e307 },
  ]
}

export function supportedBoardProject() {
  const moving = board('Sliding board', at(0, 459, 9), 200, 100, 200)
  const support = board('Sibling support', at(0, 359, 9), 1000, 100, 300)
  const panel = board('Foreign panel', at(20, 459, 172), 400, 70, 100)
  return project([panel], [unit('Cabinet', at(0, 0, 0), [moving, support])])
}
