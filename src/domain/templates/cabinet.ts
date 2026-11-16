import type { Axis, FurnitureProject, FurnitureUnit, PartV2 } from '../types'
import { validateDimensions } from '../validation'
import { defaultMaterial } from '../../editor/factories'

export interface CabinetParams {
  width: number
  height: number
  depth: number
  panelThickness: number
  shelfCount: number
}

export const cabinetName = 'Тумбочка'
const cabinetMaterial = Object.freeze({ ...defaultMaterial })
type CabinetPart = Omit<PartV2, 'id'>

export function validateCabinetParams(params: Readonly<Record<string, number>>): void {
  const { width, height, depth, panelThickness: t, shelfCount } = params
  if (!validateDimensions({ width, height, depth }).ok || !Number.isFinite(t) || t <= 0 || !Number.isInteger(shelfCount) || shelfCount < 0) {
    throw new Error('Некоректні параметри тумбочки')
  }
  if (width <= t * 2 || height <= t * 2 || depth <= t) throw new Error('Панелі не залишають внутрішнього простору')
}

export function generateCabinetParts(params: Readonly<Record<string, number>>): CabinetPart[] {
  validateCabinetParams(params)
  const { width, height, depth, panelThickness: t, shelfCount } = params
  const part = (role: string, name: string, kind: PartV2['kind'], thicknessAxis: Axis,
    x: number, y: number, z: number, w: number, h: number, d: number): CabinetPart => ({
    role, name, kind, thicknessAxis,
    localPosition: { x, y, z },
    dimensions: { width: w, height: h, depth: d },
    material: { ...cabinetMaterial, thickness: t },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  })
  const innerWidth = width - t * 2
  const innerHeight = height - t * 2
  const parts: CabinetPart[] = [
    part('left', 'Ліва боковина', 'panel', 'x', -width / 2 + t / 2, height / 2, 0, t, innerHeight, depth),
    part('right', 'Права боковина', 'panel', 'x', width / 2 - t / 2, height / 2, 0, t, innerHeight, depth),
    part('top', 'Верх', 'panel', 'y', 0, height - t / 2, 0, width, t, depth),
    part('bottom', 'Низ', 'panel', 'y', 0, t / 2, 0, width, t, depth),
    part('back', 'Задня стінка', 'back', 'z', 0, height / 2, -depth / 2 + t / 2, innerWidth, innerHeight, t),
    part('plinth', 'Цоколь', 'panel', 'z', 0, t * 1.5, depth / 2 - t / 2, innerWidth, t, t),
  ]
  for (let index = 0; index < shelfCount; index += 1) {
    const proportion = (index + 1) / (shelfCount + 1)
    const y = t + innerHeight * proportion
    parts.push(part(`shelf-${index + 1}`, `Полиця ${index + 1}`, 'shelf', 'y', 0, y, t / 2, innerWidth, t, depth - t))
  }
  return parts
}

function adjustGeometry(part: PartV2, previous: CabinetPart, next: CabinetPart): PartV2 {
  const { localPosition, dimensions, material } = part
  return {
    ...part,
    localPosition: {
      x: localPosition.x + (next.localPosition.x - previous.localPosition.x),
      y: localPosition.y + (next.localPosition.y - previous.localPosition.y),
      z: localPosition.z + (next.localPosition.z - previous.localPosition.z),
    },
    dimensions: {
      width: dimensions.width + (next.dimensions.width - previous.dimensions.width),
      height: dimensions.height + (next.dimensions.height - previous.dimensions.height),
      depth: dimensions.depth + (next.dimensions.depth - previous.dimensions.depth),
    },
    material: material.thickness === previous.material.thickness
      ? { ...material, thickness: next.material.thickness }
      : material,
  }
}

export function resizeCabinet(unit: FurnitureUnit, params: Record<string, number>): Pick<FurnitureUnit, 'parts' | 'params'> {
  // Compare nominal geometry to preserve edits in the parts owned by this instance.
  const previousParts = generateCabinetParts({ ...unit.params, shelfCount: 1 })
  const nextParts = generateCabinetParts({ ...params, shelfCount: 1 })
  const previousByRole = new Map(previousParts.map((part) => [part.role, part]))
  const nextByRole = new Map(nextParts.map((part) => [part.role, part]))
  const previousShelf = previousByRole.get('shelf-1')!
  const nextShelf = nextByRole.get('shelf-1')!
  const oldThickness = unit.params.panelThickness
  const newThickness = params.panelThickness
  const oldOpening = unit.params.height - 2 * oldThickness
  const newOpening = params.height - 2 * newThickness
  let shelfCount = 0

  const parts = unit.parts.map((part) => {
    if (part.kind === 'shelf') {
      shelfCount += 1
      const proportion = (part.localPosition.y - oldThickness) / oldOpening
      const y = oldOpening === newOpening && oldThickness === newThickness
        ? part.localPosition.y
        : newThickness + proportion * newOpening
      const resized = /^shelf-[1-9]\d*$/.test(part.role) ? adjustGeometry(part, previousShelf, nextShelf) : part
      return { ...resized, localPosition: { ...resized.localPosition, y } }
    }

    const previous = previousByRole.get(part.role)
    const next = nextByRole.get(part.role)
    return previous && next && part.kind === previous.kind
      ? adjustGeometry(part, previous, next)
      : part
  })
  return { parts, params: { ...params, shelfCount } }
}

export function createCabinetTemplate(params: CabinetParams): FurnitureProject {
  const parts = generateCabinetParts({ ...params }).map(({ role, name, kind, localPosition, dimensions, material }) => ({
    id: `cabinet-${role}`,
    name, kind, position: localPosition, dimensions, material,
  }))
  return { version: 1, name: cabinetName, parts }
}
