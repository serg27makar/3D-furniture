import type { Dimensions, Position, ValidationResult } from './types'

interface PositionedBounds {
  min: Position
  max: Position
}

export function validateDimensions(dimensions: Dimensions): ValidationResult {
  if (!dimensions || typeof dimensions !== 'object') return { ok: false, message: 'Відсутні розміри' }
  const values: Array<[keyof Dimensions, number]> = [['width', dimensions.width], ['height', dimensions.height], ['depth', dimensions.depth]]
  const invalid = values.find(([, value]) => !Number.isFinite(value) || value <= 0)
  return invalid
    ? { ok: false, message: `${invalid[0]} має бути додатним скінченним числом` }
    : { ok: true }
}

export function isFinitePosition(position: { x: number; y: number; z: number }): boolean {
  return !!position && Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z)
}

export function hasFiniteOrderedBounds({ min, max }: PositionedBounds): boolean {
  return isFinitePosition(min) && isFinitePosition(max) && min.x <= max.x && min.y <= max.y && min.z <= max.z
}

export function roundoffLimit(feature: number, ...magnitudes: number[]): number {
  // Budget for the face arithmetic while retaining at least half the significand of the affected feature.
  return Math.min(8 * Number.EPSILON * Math.max(...magnitudes), Math.sqrt(Number.EPSILON) * feature)
}

export function hasRepresentableSpans(bounds: PositionedBounds, sizes: Position): boolean {
  return hasFiniteOrderedBounds(bounds) && (['x', 'y', 'z'] as const).every((axis) => {
    const { min, max } = bounds
    const span = max[axis] - min[axis]
    const size = sizes[axis]
    return span > 0 && Math.abs(span - size) <= roundoffLimit(size, size, Math.abs(min[axis]), Math.abs(max[axis]))
  })
}

export function translateBounds({ min, max }: PositionedBounds, offset: Position): PositionedBounds {
  const translate = ({ x, y, z }: Position) => ({ x: x + offset.x, y: y + offset.y, z: z + offset.z })
  return { min: translate(min), max: translate(max) }
}
