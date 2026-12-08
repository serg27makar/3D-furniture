import { getFinishedPartBounds } from '../domain/edgeBanding'
import { Vector3 } from 'three'
import { getPartOrientation, getPivotOffset } from '../domain/rotation'
import type { Axis, FurnitureProjectV2, FurnitureUnit, PartV2, Position, Selection } from '../domain/types'
import { hasFiniteOrderedBounds, isFinitePosition, translateBounds, validateDimensions } from '../domain/validation'

export interface Aabb {
  min: Position
  max: Position
  /** Floating point error budget inherited from local coordinates and translations. */
  uncertainty?: Position
}

export const axes = ['x', 'y', 'z'] as const
const origin = { x: 0, y: 0, z: 0 }

export function roundoff(...values: number[]): number {
  return 8 * Number.EPSILON * Math.max(1, ...values.map(Math.abs))
}

export function assertValidAabb({ min, max, uncertainty }: Aabb): void {
  if (!hasFiniteOrderedBounds({ min, max })
    || (uncertainty && (!isFinitePosition(uncertainty) || axes.some((axis) => uncertainty[axis] < 0)))) {
    throw new RangeError('AABB bounds must be finite and ordered')
  }
}

export function translateAabb(bounds: Aabb, offset: Position): Aabb {
  assertValidAabb(bounds)
  if (!isFinitePosition(offset)) throw new RangeError('AABB translation must be finite')
  const tolerance = (axis: Axis) => (bounds.uncertainty?.[axis] ?? 0) + roundoff(bounds.min[axis], bounds.max[axis], offset[axis])
  const translated = {
    ...translateBounds(bounds, offset), uncertainty: { x: tolerance('x'), y: tolerance('y'), z: tolerance('z') },
  }
  assertValidAabb(translated)
  return translated
}

export function partAabb(part: PartV2, unitPosition = origin): Aabb {
  if (!isFinitePosition(part.localPosition) || !validateDimensions(part.dimensions).ok
    || !Number.isFinite(part.edgeBanding.thickness) || part.edgeBanding.thickness <= 0) {
    throw new RangeError('Part geometry must be finite and have positive dimensions')
  }
  let bounds = getFinishedPartBounds(part)
  if ((part.rotation && axes.some((axis) => part.rotation![axis] % 360 !== 0)) || (part.edgeRotationAngle ?? 0) % 360 !== 0) {
    const rotation = getPartOrientation(part)
    const pivot = getPivotOffset(part)
    const min = { x: Infinity, y: Infinity, z: Infinity }
    const max = { x: -Infinity, y: -Infinity, z: -Infinity }
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
      const point = new Vector3(x - part.localPosition.x - pivot.x, y - part.localPosition.y - pivot.y, z - part.localPosition.z - pivot.z).applyQuaternion(rotation)
      for (const axis of axes) {
        const value = point[axis] + part.localPosition[axis] + pivot[axis]
        min[axis] = Math.min(min[axis], value)
        max[axis] = Math.max(max[axis], value)
      }
    }
    bounds = { min, max }
  }
  const tolerance = (axis: Axis) => roundoff(part.localPosition[axis], bounds.min[axis], bounds.max[axis])
  return translateAabb({ ...bounds, uncertainty: { x: tolerance('x'), y: tolerance('y'), z: tolerance('z') } }, unitPosition)
}

export function unitAabb(unit: FurnitureUnit): Aabb | undefined {
  if (!isFinitePosition(unit.position)) throw new RangeError('Unit position must be finite')
  return enclose(unit.parts.map((part) => partAabb(part, unit.position)))
}

// Treat only floating point roundoff as zero; the snap radius is unrelated to collision precision.
export function signedOverlap(a: Aabb, b: Aabb, axis: Axis): number {
  const min = Math.max(a.min[axis], b.min[axis])
  const max = Math.min(a.max[axis], b.max[axis])
  const depth = max - min
  return Math.abs(depth) <= axisRoundoff(a, b, axis) ? 0 : depth
}

export function axisRoundoff(a: Aabb, b: Aabb, axis: Axis): number {
  return coordinateRoundoff(a, b, axis, Math.max(a.min[axis], b.min[axis]), Math.min(a.max[axis], b.max[axis]))
}

export function coordinateRoundoff(a: Aabb, b: Aabb, axis: Axis, ...values: number[]): number {
  return (a.uncertainty?.[axis] ?? 0) + (b.uncertainty?.[axis] ?? 0) + roundoff(...values)
}

export function hasBroadPhaseOverlap(a: Aabb, b: Aabb, padding = 0): boolean {
  assertValidAabb(a)
  assertValidAabb(b)
  const clearance = validClearance(padding)
  return axes.every((axis) => signedOverlap(a, b, axis) >= -clearance - axisRoundoff(a, b, axis))
}

export function validClearance(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0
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

function enclose(boxes: Aabb[]): Aabb | undefined {
  if (boxes.length === 0) return
  const min = { ...boxes[0].min }
  const max = { ...boxes[0].max }
  const uncertainty = { ...origin }
  for (const bounds of boxes) for (const axis of axes) {
    min[axis] = Math.min(min[axis], bounds.min[axis])
    max[axis] = Math.max(max[axis], bounds.max[axis])
    uncertainty[axis] = Math.max(uncertainty[axis], bounds.uncertainty?.[axis] ?? 0)
  }
  return { min, max, uncertainty }
}

function group(selection: Entity, parts: BoundedPart[]): PlacementGroup | undefined {
  const bounds = enclose(parts.map((part) => part.bounds))
  return bounds && { selection, bounds, parts }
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
