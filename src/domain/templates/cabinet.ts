import type { FurnitureProject, Part } from '../types'
import { validateDimensions } from '../validation'
import { defaultMaterial } from '../../editor/factories'

export interface CabinetParams {
  width: number
  height: number
  depth: number
  panelThickness: number
  shelfCount: number
}

export function createCabinetTemplate(params: CabinetParams): FurnitureProject {
  const { width, height, depth, panelThickness: t, shelfCount } = params
  if (!validateDimensions({ width, height, depth }).ok || !Number.isFinite(t) || t <= 0 || !Number.isInteger(shelfCount) || shelfCount < 0) {
    throw new Error('Некоректні параметри тумбочки')
  }
  if (width <= t * 2 || height <= t * 2 || depth <= t) throw new Error('Панелі не залишають внутрішнього простору')

  const material = { ...defaultMaterial, thickness: t }
  const part = (id: string, name: string, kind: Part['kind'], x: number, y: number, z: number, w: number, h: number, d: number): Part => ({
    id, name, kind, position: { x, y, z }, dimensions: { width: w, height: h, depth: d }, material,
  })
  const innerWidth = width - t * 2
  const innerHeight = height - t * 2
  const parts: Part[] = [
    part('cabinet-left', 'Ліва боковина', 'panel', -width / 2 + t / 2, height / 2, 0, t, innerHeight, depth),
    part('cabinet-right', 'Права боковина', 'panel', width / 2 - t / 2, height / 2, 0, t, innerHeight, depth),
    part('cabinet-top', 'Верх', 'panel', 0, height - t / 2, 0, width, t, depth),
    part('cabinet-bottom', 'Низ', 'panel', 0, t / 2, 0, width, t, depth),
    part('cabinet-back', 'Задня стінка', 'back', 0, height / 2, -depth / 2 + t / 2, innerWidth, innerHeight, t),
    part('cabinet-plinth', 'Цоколь', 'panel', 0, t * 1.5, depth / 2 - t / 2, innerWidth, t, t),
  ]
  for (let index = 0; index < shelfCount; index += 1) {
    const y = t + (innerHeight * (index + 1)) / (shelfCount + 1)
    parts.push(part(`cabinet-shelf-${index + 1}`, `Полиця ${index + 1}`, 'shelf', 0, y, t / 2, innerWidth, t, depth - t))
  }
  return { version: 1, name: 'Тумбочка', parts }
}
