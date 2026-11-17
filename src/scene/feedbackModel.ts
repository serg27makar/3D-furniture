import type { Position, Selection } from '../domain/types'
import { axes, roundoff, type Aabb } from '../geometry/aabb'
import type { PlacementRelation } from '../geometry/relations'
import type { FaceCandidate } from '../geometry/snapping'

interface FeedbackLabel {
  color: string
  label: string
}

export type InterferenceFeedback = FeedbackLabel & { kind: 'interference'; overlaps: Aabb[] }
export type PlacementFeedback = InterferenceFeedback
  | FeedbackLabel & { kind: 'contact' | 'alignment'; area: Aabb }
  | FeedbackLabel & { kind: 'gap'; from: Position; to: Position }

const green = '#67e6a5'
const yellow = '#f4d35e'
const red = '#ff5e74'
const formatDistance = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2, useGrouping: false })
const distanceLabel = (distance: number) => distance < 0.01 ? '<0,01' : formatDistance.format(distance)

function samePart(a: Extract<Selection, { type: 'part' }>, b: Extract<Selection, { type: 'part' }>): boolean {
  return a.partId === b.partId && a.unitId === b.unitId
}

function contactFeedback(area: Aabb): PlacementFeedback {
  return { kind: 'contact', color: green, label: 'Впритул', area }
}

function unchangedJoint({ moving, target, relation }: PlacementRelation, baseline: readonly PlacementRelation[]): boolean {
  const owner = moving.selection.unitId
  if (owner === undefined || owner !== target.selection.unitId) return false
  const before = baseline.find((pair) => pair.target.selection.unitId === owner
    && pair.target.selection.partId === target.selection.partId)?.relation
  if (before?.kind === 'contact' && relation.kind === 'contact') {
    const a = before.contact
    const b = relation.contact
    return a.kind === 'face' && b.kind === 'face' && a.axis === b.axis && a.movingSide === b.movingSide
  }
  return before?.kind === 'gap' && relation.kind === 'gap' && axes.every((axis) => {
    const a = before.gap.axes[axis]
    const b = relation.gap.axes[axis]
    return Math.abs(a - b) <= roundoff(moving.bounds.min[axis], target.bounds.min[axis], a, b)
  })
}

function gapEndpoints(a: Aabb, b: Aabb) {
  const from = { ...a.min }
  const to = { ...b.min }
  for (const axis of axes) {
    if (a.max[axis] < b.min[axis]) {
      from[axis] = a.max[axis]
    } else if (b.max[axis] < a.min[axis]) {
      to[axis] = b.max[axis]
    } else {
      const min = Math.max(a.min[axis], b.min[axis])
      const max = Math.min(a.max[axis], b.max[axis])
      from[axis] = to[axis] = min + (max - min) / 2
    }
  }
  return { from, to }
}

export function getInterferenceFeedback(relations: readonly PlacementRelation[]): InterferenceFeedback | undefined {
  let depth = Infinity
  const overlaps: Aabb[] = []
  for (const { relation } of relations) {
    if (relation.kind !== 'interference') continue
    const { x, y, z } = relation.interferenceDepth
    const thickness = Math.min(x, y, z)
    if (thickness < depth) {
      depth = thickness
      overlaps.unshift(relation.overlap)
    } else {
      overlaps.push(relation.overlap)
    }
  }
  if (overlaps.length) return { kind: 'interference', color: red, label: `Перетин ${distanceLabel(depth)} мм`, overlaps }
}

export function getFeedbackModel(
  relations: readonly PlacementRelation[], snap?: FaceCandidate, baseline: readonly PlacementRelation[] = [],
): PlacementFeedback | undefined {
  const interference = getInterferenceFeedback(relations)
  if (interference) return interference

  if (snap?.kind === 'contact') {
    const { axis, movingSide, targetSide } = snap
    // Opposing faces have complementary sides. The relation reports the moving side.
    if (targetSide === movingSide) return
    for (const pair of relations) {
      const { relation, moving, target } = pair
      if (relation.kind !== 'contact' || relation.contact.kind !== 'face') continue
      const { contact } = relation
      if (contact.axis === axis && contact.movingSide === movingSide
        && samePart(moving.selection, snap.moving.selection) && samePart(target.selection, snap.target.selection)) {
        return unchangedJoint(pair, baseline) ? getNearbyFeedback(relations, baseline) : contactFeedback(contact.bounds)
      }
    }
    return
  }

  if (snap?.kind === 'alignment') {
    const { axis, targetSide, target, moving, delta } = snap
    const sameOwner = moving.selection.unitId !== undefined && moving.selection.unitId === target.selection.unitId
    if (!sameOwner || delta !== 0) {
      const { bounds } = target
      const plane = bounds[targetSide][axis]
      return {
        kind: 'alignment', color: green, label: 'Грані вирівняно',
        area: { min: { ...bounds.min, [axis]: plane }, max: { ...bounds.max, [axis]: plane } },
      }
    }
    return
  }

  return getNearbyFeedback(relations, baseline)
}

function getNearbyFeedback(relations: readonly PlacementRelation[], baseline: readonly PlacementRelation[]): PlacementFeedback | undefined {
  let face: { area: Aabb; size: number } | undefined
  let gap: { from: Position; to: Position; distance: number } | undefined
  for (const pair of relations) {
    if (unchangedJoint(pair, baseline)) continue
    const { relation, moving, target } = pair
    if (relation.kind === 'contact' && relation.contact.kind === 'face') {
      const { axis, bounds } = relation.contact
      const size = axes.filter((other) => other !== axis)
        .reduce((area, other) => area * (bounds.max[other] - bounds.min[other]), 1)
      if (!face || size > face.size) face = { area: bounds, size }
    }
    if (relation.kind === 'gap' && (!gap || relation.gap.distance < gap.distance)) {
      gap = { ...gapEndpoints(moving.bounds, target.bounds), distance: relation.gap.distance }
    }
  }
  if (face) return contactFeedback(face.area)
  if (gap) {
    const { from, to, distance } = gap
    return { kind: 'gap', color: yellow, label: `Зазор ${distanceLabel(distance)} мм`, from, to }
  }
}
