import type { Dimensions, ValidationResult } from './types'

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
