import { getBandingFace } from '../domain/edgeBanding'
import type { Axis, EdgeBandingSide } from '../domain/types'

export const partDimensions = {
  x: { key: 'width', name: 'Ширина' },
  y: { key: 'height', name: 'Висота' },
  z: { key: 'depth', name: 'Глибина' },
} as const

export function partDimensionLabel(axis: Axis, thicknessAxis: Axis): string {
  return `${partDimensions[axis].name}${axis === thicknessAxis ? ' (товщина)' : ''}, мм`
}

const edgeLabels = {
  x: { min: 'Ліва', max: 'Права' },
  y: { min: 'Нижня', max: 'Верхня' },
  z: { min: 'Задня', max: 'Передня' },
} as const

export function bandingSideLabel(thicknessAxis: Axis, side: EdgeBandingSide): string {
  const { axis, direction } = getBandingFace(thicknessAxis, side)
  return edgeLabels[axis][direction]
}
