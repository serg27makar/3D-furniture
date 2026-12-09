import { Vector3 } from 'three'
import { getFinishedPartBounds } from '../domain/edgeBanding'
import { getPartOrientation, getPivotOffset } from '../domain/rotation'
import type { PartV2, Position } from '../domain/types'
import { axes, roundoff } from './aabb'
import type { Aabb } from './aabb'

interface Obb {
  center: Vector3
  directions: Vector3[]
  half: number[]
}

export function partObb(part: PartV2, offset: Position): Obb {
  const bounds = getFinishedPartBounds(part)
  const rotation = getPartOrientation(part)
  const pivot = getPivotOffset(part)
  const directions = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map((v) => v.applyQuaternion(rotation))
  const center = new Vector3(...axes.map((axis) => (bounds.min[axis] - part.localPosition[axis]) / 2
    + (bounds.max[axis] - part.localPosition[axis]) / 2 - pivot[axis]) as [number, number, number]).applyQuaternion(rotation)
  center.add(new Vector3(part.localPosition.x + pivot.x + offset.x, part.localPosition.y + pivot.y + offset.y, part.localPosition.z + pivot.z + offset.z))
  return { center, directions, half: axes.map((axis) => (bounds.max[axis] - bounds.min[axis]) / 2) }
}

function vertices(box: Obb): Vector3[] {
  const result: Vector3[] = []
  for (let i = 0; i < 8; i++) {
    const point = box.center.clone()
    for (let j = 0; j < 3; j++) point.addScaledVector(box.directions[j], (i & (1 << j) ? 1 : -1) * box.half[j])
    result.push(point)
  }
  return result
}

function closestPoint(point: Vector3, box: Obb): Vector3 {
  const relative = point.clone().sub(box.center)
  const result = box.center.clone()
  for (let i = 0; i < 3; i++) result.addScaledVector(box.directions[i], Math.max(-box.half[i], Math.min(box.half[i], relative.dot(box.directions[i]))))
  return result
}

function segmentDistanceSquared(p: Vector3, q: Vector3, r: Vector3, s: Vector3): number {
  const u = q.clone().sub(p), v = s.clone().sub(r), w = p.clone().sub(r)
  const a = u.dot(u), b = u.dot(v), c = v.dot(v), d = u.dot(w), e = v.dot(w)
  const denominator = a * c - b * b
  let t = denominator > Number.EPSILON * a * c ? Math.max(0, Math.min(1, (b * e - c * d) / denominator)) : 0
  let k = (b * t + e) / c
  if (k < 0 || k > 1) {
    k = Math.max(0, Math.min(1, k))
    t = Math.max(0, Math.min(1, (b * k - d) / a))
  }
  return w.addScaledVector(u, t).addScaledVector(v, -k).lengthSq()
}

function distance(a: Obb, b: Obb): number {
  const av = vertices(a), bv = vertices(b)
  let best = Infinity
  for (const point of av) best = Math.min(best, point.distanceToSquared(closestPoint(point, b)))
  for (const point of bv) best = Math.min(best, point.distanceToSquared(closestPoint(point, a)))
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) if (!(i & (1 << j))) {
    for (let k = 0; k < 8; k++) for (let l = 0; l < 3; l++) if (!(k & (1 << l))) {
      best = Math.min(best, segmentDistanceSquared(av[i], av[i | (1 << j)], bv[k], bv[k | (1 << l)]))
    }
  }
  return Math.sqrt(best)
}

/** SAT classification and Euclidean distance between finished oriented boxes. */
export function compareObbs(a: Obb, b: Obb, ab: Aabb, bb: Aabb): { kind: 'gap'; distance: number } | { kind: 'contact' | 'interference' } {
  const candidates = [...a.directions, ...b.directions]
  for (const u of a.directions) for (const v of b.directions) candidates.push(u.clone().cross(v))
  const delta = b.center.clone().sub(a.center)
  const tolerance = axes.reduce((sum, axis) => sum + (ab.uncertainty?.[axis] ?? 0) + (bb.uncertainty?.[axis] ?? 0), 0)
    + roundoff(...a.center.toArray(), ...b.center.toArray(), ...a.half, ...b.half)
  let touching = false
  for (const candidate of candidates) {
    const length = candidate.length()
    if (length <= 8 * Number.EPSILON) continue
    const axis = candidate.clone().multiplyScalar(1 / length)
    const radius = (box: Obb) => box.directions.reduce((sum, direction, i) => sum + box.half[i] * Math.abs(direction.dot(axis)), 0)
    const overlap = radius(a) + radius(b) - Math.abs(delta.dot(axis))
    if (overlap < -tolerance) return { kind: 'gap', distance: distance(a, b) }
    if (overlap <= tolerance) touching = true
  }
  return { kind: touching ? 'contact' : 'interference' }
}
