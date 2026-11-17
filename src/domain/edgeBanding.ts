import type { Axis, Dimensions, PartV2, Position } from './types'

const faceDimensions: Record<Axis, readonly [keyof Dimensions, keyof Dimensions]> = {
  x: ['height', 'depth'],
  y: ['width', 'depth'],
  z: ['width', 'height'],
}

export function getRawCutDimensions(part: Pick<PartV2, 'dimensions' | 'edgeBanding' | 'thicknessAxis'>): Dimensions {
  const { dimensions, edgeBanding, thicknessAxis } = part
  const { sides, thickness, includedInFinishedSize } = edgeBanding
  if (!includedInFinishedSize) return { ...dimensions }

  const [u, v] = faceDimensions[thicknessAxis]
  const uCount = Number(sides.includes('minU')) + Number(sides.includes('maxU'))
  const vCount = Number(sides.includes('minV')) + Number(sides.includes('maxV'))
  return { ...dimensions, [u]: dimensions[u] - uCount * thickness, [v]: dimensions[v] - vCount * thickness }
}

const partAxes = { width: 'x', height: 'y', depth: 'z' } as const

export function getFinishedPartBounds(part: PartV2): { min: Position; max: Position } {
  const { localPosition: { x, y, z }, dimensions: { width, height, depth }, edgeBanding, thicknessAxis } = part
  const min = { x: x - width / 2, y: y - height / 2, z: z - depth / 2 }
  const max = { x: x + width / 2, y: y + height / 2, z: z + depth / 2 }
  if (!edgeBanding.includedInFinishedSize) {
    const [u, v] = faceDimensions[thicknessAxis].map((dimension) => partAxes[dimension])
    if (edgeBanding.sides.includes('minU')) min[u] -= edgeBanding.thickness
    if (edgeBanding.sides.includes('maxU')) max[u] += edgeBanding.thickness
    if (edgeBanding.sides.includes('minV')) min[v] -= edgeBanding.thickness
    if (edgeBanding.sides.includes('maxV')) max[v] += edgeBanding.thickness
  }
  return { min, max }
}
