import { calculateFinishedSize, calculateRawCutSize, edgeBandingSides, getBandingFace, getFinishedPartBounds, getRawPartBounds } from '../domain/edgeBanding'
import type { Dimensions, Part, PartV2, Position } from '../domain/types'

export function getPartAppearance(part: Pick<Part, 'material'>, selected: boolean) {
  return {
    materialColor: part.material.color,
    emissive: selected ? '#f0a64b' : '#000000',
    emissiveIntensity: selected ? 0.14 : 0,
    edgeColor: '#17120d',
    edgeScale: selected ? 1.004 : 1.002,
    edgeWidth: selected ? 1.4 : 1,
  }
}

const origin = { x: 0, y: 0, z: 0 }
const axisIndex = { x: 0, y: 1, z: 2 } as const

function boxSize({ width, height, depth }: Dimensions): [number, number, number] {
  return [width, height, depth]
}

function centerOf({ min, max }: { min: Position; max: Position }): Position {
  return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
}

export function getPartRenderLayout(part: PartV2) {
  const local = { ...part, localPosition: origin }
  const rawBounds = getRawPartBounds(local)
  const raw = { center: centerOf(rawBounds), size: boxSize(calculateRawCutSize(part)) }
  const finished = { center: centerOf(getFinishedPartBounds(local)), size: boxSize(calculateFinishedSize(part)) }
  const { sides, thickness } = part.edgeBanding
  const strips = edgeBandingSides.filter((side) => sides.includes(side)).map((side) => {
    const { axis, direction } = getBandingFace(part.thicknessAxis, side)
    const base = side === 'minU' || side === 'maxU' ? raw : finished
    const center = { ...base.center, [axis]: rawBounds[direction][axis] + (direction === 'min' ? -thickness / 2 : thickness / 2) }
    const size = [...base.size] as typeof base.size
    size[axisIndex[axis]] = thickness
    return { side, center, size }
  })
  return { raw, finished, strips }
}
