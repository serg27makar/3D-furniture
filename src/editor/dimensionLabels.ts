import type { Axis } from '../domain/types'

export const partDimensions = {
  x: { key: 'width', name: 'Ширина' },
  y: { key: 'height', name: 'Висота' },
  z: { key: 'depth', name: 'Глибина' },
} as const

export function partDimensionLabel(axis: Axis, thicknessAxis: Axis): string {
  return `${partDimensions[axis].name}${axis === thicknessAxis ? ' (товщина)' : ''}, мм`
}
