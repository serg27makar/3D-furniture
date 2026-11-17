import { isPartV2 } from './migrateProject'
import type { Axis, FurnitureProjectV2, PartV2, Position, Selection } from './types'
import { isFinitePosition } from './validation'

export { moveUnit, resizeUnit } from './units'

export type PartSelection = Extract<Selection, { type: 'part' }>
export type PartFace = { axis: Axis; side: 'min' | 'max' }

const dimensionByAxis = { x: 'width', y: 'height', z: 'depth' } as const

function updatePart(
  project: FurnitureProjectV2,
  { unitId, partId }: PartSelection,
  update: (part: PartV2) => PartV2,
): FurnitureProjectV2 {
  const unit = unitId === undefined ? undefined : project.units.find((candidate) => candidate.id === unitId)
  if (unitId !== undefined && !unit) return project
  const parts = unit?.parts ?? project.looseParts
  const index = parts.findIndex((part) => part.id === partId)
  if (index === -1) return project

  const nextPart = update(parts[index])
  if (nextPart === parts[index]) return project
  const updated = [...parts]
  updated[index] = nextPart
  if (!unit) return { ...project, looseParts: updated }
  return { ...project, units: project.units.map((candidate) => candidate === unit ? { ...unit, parts: updated } : candidate) }
}

export function movePart(project: FurnitureProjectV2, selection: PartSelection, position: Position): FurnitureProjectV2 {
  if (!isFinitePosition(position)) throw new Error('Некоректне положення деталі')
  return updatePart(project, selection, (part) => {
    const { x, y, z } = part.localPosition
    if (position.x === x && position.y === y && position.z === z) return part
    return { ...part, localPosition: { ...position } }
  })
}

// Delta is the signed displacement of the moving face along the axis, in millimeters.
export function resizePartFace(project: FurnitureProjectV2, selection: PartSelection, { axis, side }: PartFace, delta: number): FurnitureProjectV2 {
  return updatePart(project, selection, (part) => {
    if (axis === part.thicknessAxis || delta === 0) return part
    const dimension = dimensionByAxis[axis]
    const updated = {
      ...part,
      dimensions: { ...part.dimensions, [dimension]: part.dimensions[dimension] + (side === 'max' ? delta : -delta) },
      localPosition: { ...part.localPosition, [axis]: part.localPosition[axis] + delta / 2 },
    }
    if (!isPartV2(updated)) throw new Error('Некоректні розміри деталі')
    return updated
  })
}
