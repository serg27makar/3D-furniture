import { Euler, Vector3 } from 'three'
import { getFinishedPartBounds } from '../domain/edgeBanding'
import type { FurnitureProjectV2, Position, Selection } from '../domain/types'
import { axes, roundoff, type Aabb } from '../geometry/aabb'
import type { PlacementRelation } from '../geometry/relations'
import type { FaceCandidate } from '../geometry/snapping'

interface FeedbackLabel {
  color: string
  label: string
}

type PartPair = { moving: Extract<Selection, { type: 'part' }>; target: Extract<Selection, { type: 'part' }> }
export type InterferenceFeedback = FeedbackLabel & { kind: 'interference'; overlaps: Aabb[]; pairs: PartPair[] }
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
  const pairs: PartPair[] = []
  for (const { relation, moving, target } of relations) {
    if (relation.kind !== 'interference') continue
    const pair = { moving: moving.selection, target: target.selection }
    const { x, y, z } = relation.interferenceDepth
    const thickness = Math.min(x, y, z)
    if (thickness < depth) {
      depth = thickness
      overlaps.unshift(relation.overlap)
      pairs.unshift(pair)
    } else {
      overlaps.push(relation.overlap)
      pairs.push(pair)
    }
  }
  if (overlaps.length) return { kind: 'interference', color: red, label: `Перетин ${distanceLabel(depth)} мм`, overlaps, pairs }
}

export function intersectionVertices(project: FurnitureProjectV2, pair: PartPair): Vector3[] | undefined {
  const find = (selection: PartPair['moving']) => {
    const unit = selection.unitId === undefined ? undefined : project.units.find((item) => item.id === selection.unitId)
    const part = (selection.unitId === undefined ? project.looseParts : unit?.parts)?.find((item) => item.id === selection.partId)
    return part && { part, offset: unit?.position ?? { x: 0, y: 0, z: 0 } }
  }
  const boxes = [find(pair.moving), find(pair.target)]
  if (boxes.some((box) => !box)) return []
  if (boxes.every((box) => !box!.part.rotation || axes.every((axis) => box!.part.rotation![axis] % 360 === 0))) return

  const anchor = new Vector3().copy(boxes[0]!.part.localPosition).add(new Vector3().copy(boxes[0]!.offset))
  const planes: { normal: Vector3; distance: number }[] = []
  for (const box of boxes) {
    const { part, offset } = box!
    const bounds = getFinishedPartBounds(part)
    const rotation = part.rotation ?? { x: 0, y: 0, z: 0 }
    const euler = new Euler(...axes.map((axis) => (rotation[axis] % 360) * Math.PI / 180) as [number, number, number])
    const origin = new Vector3().copy(part.localPosition).add(new Vector3().copy(offset)).sub(anchor)
    for (const axis of axes) {
      const direction = new Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0).applyEuler(euler)
      for (const side of ['min', 'max'] as const) {
        const sign = side === 'max' ? 1 : -1
        const normal = direction.clone().multiplyScalar(sign)
        planes.push({ normal, distance: normal.dot(origin) + sign * (bounds[side][axis] - part.localPosition[axis]) })
      }
    }
  }
  const scale = Math.max(1, ...planes.map((plane) => Math.abs(plane.distance)))
  const epsilon = scale * 1e-10
  const vertices: Vector3[] = []
  for (let i = 0; i < planes.length; i++) for (let j = i + 1; j < planes.length; j++) for (let k = j + 1; k < planes.length; k++) {
    const a = planes[i], b = planes[j], c = planes[k]
    const bc = new Vector3().crossVectors(b.normal, c.normal)
    const determinant = a.normal.dot(bc)
    if (Math.abs(determinant) < 1e-12) continue
    const point = bc.multiplyScalar(a.distance)
      .add(new Vector3().crossVectors(c.normal, a.normal).multiplyScalar(b.distance))
      .add(new Vector3().crossVectors(a.normal, b.normal).multiplyScalar(c.distance)).divideScalar(determinant)
    if (planes.some((plane) => plane.normal.dot(point) > plane.distance + epsilon)) continue
    if (!vertices.some((vertex) => vertex.distanceTo(point) <= epsilon)) vertices.push(point)
  }
  if (vertices.length < 4 || !vertices.some((a) => vertices.some((b) => vertices.some((c) =>
    Math.abs(new Vector3().subVectors(a, vertices[0]).dot(new Vector3().crossVectors(
      new Vector3().subVectors(b, vertices[0]), new Vector3().subVectors(c, vertices[0]),
    ))) > epsilon ** 3)))) return []
  return vertices.map((vertex) => vertex.add(anchor))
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
