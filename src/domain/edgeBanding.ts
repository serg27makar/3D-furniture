import type { Axis, Dimensions, PartV2 } from './types'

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
