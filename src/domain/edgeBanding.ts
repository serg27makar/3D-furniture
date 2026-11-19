import type { Axis, Dimensions, EdgeBanding, EdgeBandingSide, FurnitureUnit, PartV2, Position, ValidationResult } from './types'
import { hasFiniteOrderedBounds, hasRepresentableSpans, translateBounds, validateDimensions } from './validation'

export const edgeBandingSides = ['minU', 'maxU', 'minV', 'maxV'] as const satisfies readonly EdgeBandingSide[]

const faceAxes: Record<Axis, readonly [Axis, Axis]> = {
  x: ['y', 'z'],
  y: ['x', 'z'],
  z: ['x', 'y'],
}
const dimensionByAxis = { x: 'width', y: 'height', z: 'depth' } as const

type BandingPart = Pick<PartV2, 'dimensions' | 'edgeBanding' | 'thicknessAxis'>
type PositionedBandingPart = BandingPart & Pick<PartV2, 'localPosition'>

export function getBandingFace(thicknessAxis: Axis, side: EdgeBandingSide) {
  const [u, v] = faceAxes[thicknessAxis]
  return {
    axis: side === 'minU' || side === 'maxU' ? u : v,
    direction: side === 'minU' || side === 'minV' ? 'min' as const : 'max' as const,
  }
}

function bandCounts({ sides }: EdgeBanding) {
  return {
    u: Number(sides.includes('minU')) + Number(sides.includes('maxU')),
    v: Number(sides.includes('minV')) + Number(sides.includes('maxV')),
  }
}

function sizeWithAllowance(part: BandingPart, sign: 1 | -1): Dimensions {
  const { dimensions, edgeBanding, thicknessAxis } = part
  const [u, v] = faceAxes[thicknessAxis].map((axis) => dimensionByAxis[axis])
  const count = bandCounts(edgeBanding)
  return {
    ...dimensions,
    [u]: dimensions[u] + sign * count.u * edgeBanding.thickness,
    [v]: dimensions[v] + sign * count.v * edgeBanding.thickness,
  }
}

export function calculateRawCutSize(part: BandingPart): Dimensions {
  return part.edgeBanding.includedInFinishedSize ? sizeWithAllowance(part, -1) : { ...part.dimensions }
}

export function calculateFinishedSize(part: BandingPart): Dimensions {
  return part.edgeBanding.includedInFinishedSize ? { ...part.dimensions } : sizeWithAllowance(part, 1)
}

export function calculateBandLength(part: BandingPart): number {
  const [u, v] = faceAxes[part.thicknessAxis].map((axis) => dimensionByAxis[axis])
  const count = bandCounts(part.edgeBanding)
  // Fit strips at the U faces to the raw board. Strips at the V faces then cover the corner joints.
  return count.u * calculateRawCutSize(part)[v] + count.v * calculateFinishedSize(part)[u]
}

export function validateEdgeBandingDimensions(part: BandingPart): ValidationResult {
  const { thickness } = part.edgeBanding
  if (!Number.isFinite(thickness) || thickness <= 0) {
    return { ok: false, message: 'Товщина кромки має бути додатним скінченним числом' }
  }
  if (!validateDimensions(calculateRawCutSize(part)).ok) {
    return { ok: false, message: 'Зменште товщину кромки, щоб розміри заготовки залишалися додатними' }
  }
  if (!validateDimensions(calculateFinishedSize(part)).ok) {
    return { ok: false, message: 'Розміри деталі з кромкою поза допустимим діапазоном' }
  }
  return { ok: true }
}

function getPartBounds(part: PositionedBandingPart, allowance: -1 | 0 | 1): { min: Position; max: Position } {
  const { localPosition: { x, y, z }, dimensions: { width, height, depth }, edgeBanding, thicknessAxis } = part
  const min = { x: x - width / 2, y: y - height / 2, z: z - depth / 2 }
  const max = { x: x + width / 2, y: y + height / 2, z: z + depth / 2 }
  if (allowance !== 0) {
    const thickness = allowance * edgeBanding.thickness
    for (const side of edgeBandingSides) {
      if (!edgeBanding.sides.includes(side)) continue
      const { axis, direction } = getBandingFace(thicknessAxis, side)
      if (direction === 'min') min[axis] -= thickness
      else max[axis] += thickness
    }
  }
  return { min, max }
}

export function getRawPartBounds(part: PositionedBandingPart) {
  return getPartBounds(part, part.edgeBanding.includedInFinishedSize ? -1 : 0)
}

export function getFinishedPartBounds(part: PositionedBandingPart) {
  return getPartBounds(part, part.edgeBanding.includedInFinishedSize ? 0 : 1)
}

export function hasValidFinishedPartBounds(part: PositionedBandingPart, ownerOffset?: Position): boolean {
  const local = getFinishedPartBounds(part)
  return hasFiniteOrderedBounds(local) && (!ownerOffset || hasFiniteOrderedBounds(translateBounds(local, ownerOffset)))
}

export function hasValidUnitPartBounds({ position, parts }: Pick<FurnitureUnit, 'position' | 'parts'>): boolean {
  return parts.every((part) => hasValidFinishedPartBounds(part, position))
}

export function hasRepresentableFinishedPartBounds(part: PositionedBandingPart, ownerOffset?: Position): boolean {
  const local = getFinishedPartBounds(part)
  const { width, height, depth } = calculateFinishedSize(part)
  const size = { x: width, y: height, z: depth }
  return hasRepresentableSpans(local, size) && (!ownerOffset || hasRepresentableSpans(translateBounds(local, ownerOffset), size))
}

// Include banding when using the unit's physical envelope for a transform or its cage.
export function getFinishedUnitBounds(parts: readonly PartV2[]): ReturnType<typeof getFinishedPartBounds> | undefined {
  if (parts.length === 0) return
  const bounds = getFinishedPartBounds(parts[0])
  for (const part of parts.slice(1)) {
    const partBounds = getFinishedPartBounds(part)
    for (const axis of ['x', 'y', 'z'] as const) {
      bounds.min[axis] = Math.min(bounds.min[axis], partBounds.min[axis])
      bounds.max[axis] = Math.max(bounds.max[axis], partBounds.max[axis])
    }
  }
  return bounds
}
