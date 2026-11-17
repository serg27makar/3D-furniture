import { getFinishedPartBounds, getFinishedUnitBounds } from '../domain/edgeBanding'
import type { Axis, FurnitureProjectV2, FurnitureUnit, PartV2, Position, Selection } from '../domain/types'

export interface Aabb {
  min: Position
  max: Position
}

export const axes = ['x', 'y', 'z'] as const
const origin = { x: 0, y: 0, z: 0 }

export function roundoff(...values: number[]): number {
  return 8 * Number.EPSILON * Math.max(1, ...values.map(Math.abs))
}

export function translateAabb(bounds: Aabb, offset: Position): Aabb {
  const translate = ({ x, y, z }: Position) => ({ x: x + offset.x, y: y + offset.y, z: z + offset.z })
  return { min: translate(bounds.min), max: translate(bounds.max) }
}

export function partAabb(part: PartV2, unitPosition = origin): Aabb {
  return translateAabb(getFinishedPartBounds(part), unitPosition)
}

export function unitAabb(unit: FurnitureUnit): Aabb | undefined {
  const envelope = getFinishedUnitBounds(unit.parts)
  return envelope && translateAabb(envelope, unit.position)
}

// Treat only floating point roundoff as zero; the snap radius is unrelated to collision precision.
export function signedOverlap(a: Aabb, b: Aabb, axis: Axis): number {
  const min = Math.max(a.min[axis], b.min[axis])
  const max = Math.min(a.max[axis], b.max[axis])
  const depth = max - min
  return Math.abs(depth) <= roundoff(min, max) ? 0 : depth
}

export function axisRoundoff(a: Aabb, b: Aabb, axis: Axis): number {
  return roundoff(Math.max(a.min[axis], b.min[axis]), Math.min(a.max[axis], b.max[axis]))
}

export function hasBroadPhaseOverlap(a: Aabb, b: Aabb, padding = 0): boolean {
  return axes.every((axis) => signedOverlap(a, b, axis) >= -padding - axisRoundoff(a, b, axis))
}

type Entity = NonNullable<Selection>

export interface PlacementOptions {
  /** Ignore unavailable targets, such as hidden units or individual parts. */
  exclude?: (selection: Entity) => boolean
}

export interface BoundedPart {
  selection: Extract<Entity, { type: 'part' }>
  bounds: Aabb
}

interface PlacementGroup {
  selection: Entity
  bounds: Aabb
  parts: BoundedPart[]
}

function group(selection: Entity, parts: BoundedPart[]): PlacementGroup | undefined {
  if (parts.length === 0) return
  const bounds = { min: { ...parts[0].bounds.min }, max: { ...parts[0].bounds.max } }
  for (const part of parts.slice(1)) for (const axis of axes) {
    bounds.min[axis] = Math.min(bounds.min[axis], part.bounds.min[axis])
    bounds.max[axis] = Math.max(bounds.max[axis], part.bounds.max[axis])
  }
  return { selection, bounds, parts }
}

export function getPlacementGeometry(project: FurnitureProjectV2, selection: Selection, { exclude }: PlacementOptions = {}) {
  let moving: PlacementGroup | undefined
  const targets: PlacementGroup[] = []
  if (!selection) return { moving, targets }

  for (const unit of project.units) {
    const sameOwner = selection.unitId === unit.id
    const owner = { type: 'unit', unitId: unit.id } as const
    const movingUnit = sameOwner && selection.type === 'unit'
    const targetUnit = !movingUnit && !exclude?.(owner)
    const parts: BoundedPart[] = []
    for (const part of unit.parts) {
      const entity = { type: 'part', partId: part.id, unitId: unit.id } as const
      if (sameOwner && selection.type === 'part' && selection.partId === part.id) {
        moving = group(entity, [{ selection: entity, bounds: partAabb(part, unit.position) }])
      } else if (movingUnit || (targetUnit && !exclude?.(entity))) {
        parts.push({ selection: entity, bounds: partAabb(part, unit.position) })
      }
    }
    const bounded = group(owner, parts)
    if (movingUnit) moving = bounded
    else if (bounded) targets.push(bounded)
  }

  for (const part of project.looseParts) {
    const entity = { type: 'part', partId: part.id } as const
    const selected = selection.type === 'part' && selection.unitId === undefined && selection.partId === part.id
    if (!selected && exclude?.(entity)) continue
    const bounds = partAabb(part)
    const bounded = { selection: entity, bounds, parts: [{ selection: entity, bounds }] }
    if (selected) moving = bounded
    else targets.push(bounded)
  }
  return { moving, targets }
}
