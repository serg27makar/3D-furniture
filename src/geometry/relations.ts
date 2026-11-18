import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { assertValidAabb, axes, axisRoundoff, getPlacementGeometry, hasBroadPhaseOverlap, roundoff, signedOverlap, validClearance } from './aabb'
import type { Aabb, BoundedPart, PlacementOptions } from './aabb'

export type Contact =
  | { kind: 'face'; axis: Axis; movingSide: 'min' | 'max'; bounds: Aabb }
  | { kind: 'edge' | 'corner'; bounds: Aabb }

export type AabbRelation =
  | { kind: 'gap'; gap: { axes: Position; distance: number; normalAxis?: Axis } }
  | { kind: 'contact'; contact: Contact }
  | {
    kind: 'interference'; interferenceDepth: Position; overlap: Aabb
    minimumTranslation: { axis: Axis; distance: number; delta: Position }
  }

export function compareAabbs(moving: Aabb, target: Aabb): AabbRelation {
  assertValidAabb(moving)
  assertValidAabb(target)
  const depth = {
    x: signedOverlap(moving, target, 'x'),
    y: signedOverlap(moving, target, 'y'),
    z: signedOverlap(moving, target, 'z'),
  }
  const separated = axes.filter((axis) => depth[axis] < 0)
  if (separated.length !== 0) {
    const gaps = { x: Math.max(0, -depth.x), y: Math.max(0, -depth.y), z: Math.max(0, -depth.z) }
    const distance = Math.hypot(gaps.x, gaps.y, gaps.z)
    const [axis] = separated
    const projected = separated.length === 1 && axes.every((other) => other === axis || depth[other] > 0)
    return { kind: 'gap', gap: { axes: gaps, distance, ...(projected && { normalAxis: axis }) } }
  }

  const touching = axes.filter((axis) => depth[axis] === 0)
  const overlap: Aabb = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }
  for (const axis of axes) {
    const min = Math.max(moving.min[axis], target.min[axis])
    const max = Math.min(moving.max[axis], target.max[axis])
    overlap.min[axis] = depth[axis] === 0 ? min + (max - min) / 2 : min
    overlap.max[axis] = depth[axis] === 0 ? overlap.min[axis] : max
  }

  if (touching.length === 1) {
    const [axis] = touching
    const movingSide = Math.abs(target.min[axis] - moving.max[axis]) <= Math.abs(moving.min[axis] - target.max[axis])
      ? 'max' : 'min'
    return { kind: 'contact', contact: { kind: 'face', axis, movingSide, bounds: overlap } }
  }
  if (touching.length > 1) {
    return { kind: 'contact', contact: { kind: touching.length === 2 ? 'edge' : 'corner', bounds: overlap } }
  }

  // Intersection length is not the displacement required to clear a contained box.
  const exit = (axis: Axis) => {
    const negative = target.min[axis] - moving.max[axis]
    const positive = target.max[axis] - moving.min[axis]
    return -negative <= positive ? negative : positive
  }
  let shortest: Axis = 'x'
  for (const axis of axes) if (Math.abs(exit(axis)) < Math.abs(exit(shortest))) shortest = axis
  const displacement = exit(shortest)
  return {
    kind: 'interference', interferenceDepth: depth, overlap,
    minimumTranslation: { axis: shortest, distance: Math.abs(displacement), delta: { x: 0, y: 0, z: 0, [shortest]: displacement } },
  }
}

export interface PlacementRelation {
  moving: BoundedPart
  target: BoundedPart
  relation: AabbRelation
}

/** Report exact selected-part relations. Unit envelopes only discard distant groups. */
export function analyzePlacement(
  project: FurnitureProjectV2, selection: Selection, { maxGap = 0, ...options }: PlacementOptions & { maxGap?: number } = {},
): PlacementRelation[] {
  const clearance = validClearance(maxGap)
  const { moving, targets } = getPlacementGeometry(project, selection, options)
  const results: PlacementRelation[] = []
  if (!moving) return results
  for (const group of targets) {
    if (!hasBroadPhaseOverlap(moving.bounds, group.bounds, clearance)) continue
    for (const source of moving.parts) for (const target of group.parts) {
      const relation = compareAabbs(source.bounds, target.bounds)
      if (relation.kind === 'gap' && relation.gap.distance > clearance) {
        if (!Number.isFinite(relation.gap.distance)) continue
        const uncertainty = Math.hypot(...axes.filter((axis) => relation.gap.axes[axis] > 0)
          .map((axis) => axisRoundoff(source.bounds, target.bounds, axis)))
        if (relation.gap.distance > clearance + uncertainty + roundoff(clearance, relation.gap.distance)) continue
      }
      results.push({ moving: source, target, relation })
    }
  }
  return results
}
