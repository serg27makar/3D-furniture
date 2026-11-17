import { resizePartFace, resizeUnitFace } from '../domain/transforms'
import type { PartFace } from '../domain/transforms'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { axes, axisRoundoff, getPlacementGeometry, hasBroadPhaseOverlap, roundoff, signedOverlap, translateAabb } from './aabb'
import type { Aabb, BoundedPart, PlacementOptions } from './aabb'

export const GRID_STEP = 10
export const FACE_SNAP_TOLERANCE = 15
const sides = ['min', 'max'] as const

export interface MoveTransform {
  type: 'move'
  axes: readonly Axis[]
  /** Pointer translation relative to the drag start, in mm. */
  delta: Position
}

export interface ResizeTransform {
  type: 'resize'
  face: PartFace
  /** Signed coordinate change of the moving face, in mm. */
  delta: number
}

export type SnapTransform = MoveTransform | ResizeTransform

export interface FaceCandidate {
  kind: 'contact' | 'alignment'
  axis: Axis
  movingSide: PartFace['side']
  targetSide: PartFace['side']
  moving: BoundedPart
  target: BoundedPart
  correction: number
  /** Delta from the drag start that puts the two planes together. */
  delta: number
  projectedArea: number
}

export interface SnapOptions extends PlacementOptions {
  faceSnap?: boolean
}

export function snapGridDelta(delta: number): number {
  const magnitude = Math.abs(delta)
  // Match the pointer adapter's roundoff allowance when converting scene units to millimeters.
  const snapped = Math.round((magnitude + 1e-9) / GRID_STEP) * GRID_STEP
  return snapped === 0 ? 0 : Math.sign(delta) * snapped
}

function gridMove({ delta, axes: active }: MoveTransform): Position {
  return {
    x: active.includes('x') ? snapGridDelta(delta.x) : 0,
    y: active.includes('y') ? snapGridDelta(delta.y) : 0,
    z: active.includes('z') ? snapGridDelta(delta.z) : 0,
  }
}

function projection(a: Aabb, b: Aabb, axis: Axis) {
  const [u, v] = axes.filter((other) => other !== axis)
  const first = signedOverlap(a, b, u)
  const second = signedOverlap(a, b, v)
  return {
    overlaps: first > 0 && second > 0,
    area: Math.max(0, first) * Math.max(0, second),
    // Align outer faces of neighbors across a seam, not objects diagonal to each other.
    nearby: (first > 0 && second >= -FACE_SNAP_TOLERANCE - axisRoundoff(a, b, v))
      || (second > 0 && first >= -FACE_SNAP_TOLERANCE - axisRoundoff(a, b, u)),
  }
}

function coincide(a: number, b: number): boolean {
  return Math.abs(a - b) <= roundoff(a, b)
}

const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

function comparePart(a: BoundedPart, b: BoundedPart): number {
  return compareText(a.selection.unitId ?? '', b.selection.unitId ?? '') || compareText(a.selection.partId, b.selection.partId)
}

function compareCandidates(a: FaceCandidate, b: FaceCandidate): number {
  return Math.abs(a.correction) - Math.abs(b.correction)
    || Number(a.kind === 'alignment') - Number(b.kind === 'alignment')
    || b.projectedArea - a.projectedArea
    || axes.indexOf(a.axis) - axes.indexOf(b.axis)
    || comparePart(a.target, b.target) || comparePart(a.moving, b.moving)
    || sides.indexOf(a.movingSide) - sides.indexOf(b.movingSide)
    || sides.indexOf(a.targetSide) - sides.indexOf(b.targetSide)
}

function thicknessFace(project: FurnitureProjectV2, selection: Selection, { axis }: PartFace): boolean {
  if (selection?.type !== 'part') return false
  const parts = selection.unitId === undefined ? project.looseParts
    : project.units.find(({ id }) => id === selection.unitId)?.parts
  return parts?.find(({ id }) => id === selection.partId)?.thicknessAxis === axis
}

function resizeSample(bounds: Aabb, { axis, side }: PartFace, delta: number): Aabb {
  const pointer = bounds[side][axis] + delta
  const anchor = bounds[side === 'min' ? 'max' : 'min'][axis]
  return { min: { ...bounds.min, [axis]: Math.min(pointer, anchor) }, max: { ...bounds.max, [axis]: Math.max(pointer, anchor) } }
}

/** Candidate proximity uses the raw pointer on its axis and the final grid delta on the other axes. */
export function findCompatibleFaces(
  project: FurnitureProjectV2, selection: Selection, transform: SnapTransform, options: PlacementOptions = {},
): FaceCandidate[] {
  if (transform.type === 'resize' && thicknessFace(project, selection, transform.face)) return []
  const { moving, targets } = getPlacementGeometry(project, selection, options)
  if (!moving) return []

  const candidates: FaceCandidate[] = []
  const active = transform.type === 'move' ? transform.axes : [transform.face.axis]
  const grid = transform.type === 'move' ? gridMove(transform) : { x: 0, y: 0, z: 0 }
  for (const axis of axes) {
    if (!active.includes(axis)) continue
    const raw = transform.type === 'move' ? transform.delta[axis] : transform.delta
    if (!Number.isFinite(raw)) continue
    const sample = transform.type === 'move'
      ? translateAabb(moving.bounds, { ...grid, [axis]: raw }) : resizeSample(moving.bounds, transform.face, raw)
    const movingSides = transform.type === 'move' ? sides : [transform.face.side]

    for (const group of targets) {
      if (!hasBroadPhaseOverlap(sample, group.bounds, FACE_SNAP_TOLERANCE)) continue
      const bothUnits = moving.selection.type === 'unit' && group.selection.type === 'unit'
      for (const source of moving.parts) for (const target of group.parts) {
        const projected = projection(transform.type === 'move' ? translateAabb(source.bounds, grid) : source.bounds, target.bounds, axis)
        if (!projected.overlaps && !(bothUnits && projected.nearby)) continue

        for (const movingSide of movingSides) {
          const from = source.bounds[movingSide][axis]
          const movingOuter = coincide(from, moving.bounds[movingSide][axis])
          if (transform.type === 'resize' && !movingOuter) continue
          for (const targetSide of sides) {
            const to = target.bounds[targetSide][axis]
            const kind = movingSide === targetSide ? 'alignment' : 'contact'
            if (!projected.overlaps && (kind === 'contact' || !movingOuter || !coincide(to, group.bounds[targetSide][axis]))) continue
            const delta = to - from
            const correction = delta - raw
            if (Math.abs(correction) > FACE_SNAP_TOLERANCE + roundoff(from, to, raw)) continue
            candidates.push({ kind, axis, movingSide, targetSide, moving: source, target, correction, delta, projectedArea: projected.area })
          }
        }
      }
    }
  }
  return candidates.sort(compareCandidates)
}

function validResizeCandidate(project: FurnitureProjectV2, selection: Selection, face: PartFace, candidate: FaceCandidate): boolean {
  if (!selection) return false
  try {
    // Regeneration can reject a dimension or move constituent faces. Confirm the actual result.
    const resized = selection.type === 'unit'
      ? resizeUnitFace(project, selection.unitId, face, candidate.delta)
      : resizePartFace(project, selection, face, candidate.delta)
    const { moving } = getPlacementGeometry(resized, selection, { exclude: () => true })
    const part = moving?.parts.find(({ selection }) => selection.partId === candidate.moving.selection.partId)
    if (!part || !coincide(part.bounds[face.side][face.axis], candidate.target.bounds[candidate.targetSide][face.axis])) return false
    const projected = projection(part.bounds, candidate.target.bounds, face.axis)
    return projected.overlaps || (candidate.kind === 'alignment' && candidate.projectedArea === 0 && projected.nearby)
  } catch {
    return false
  }
}

export interface SnapResult<T extends SnapTransform> {
  transform: T
  snap?: FaceCandidate
}

export function snapTransform(project: FurnitureProjectV2, selection: Selection, transform: MoveTransform, options?: SnapOptions): SnapResult<MoveTransform>
export function snapTransform(project: FurnitureProjectV2, selection: Selection, transform: ResizeTransform, options?: SnapOptions): SnapResult<ResizeTransform>
export function snapTransform(project: FurnitureProjectV2, selection: Selection, transform: SnapTransform, options?: SnapOptions): SnapResult<SnapTransform>
/** Choose one face per gesture and keep all other active axes on the grid. Commit this exact result. */
export function snapTransform(
  project: FurnitureProjectV2, selection: Selection, transform: SnapTransform, options: SnapOptions = {},
): SnapResult<SnapTransform> {
  if (transform.type === 'resize' && thicknessFace(project, selection, transform.face)) {
    return { transform: { ...transform, delta: 0 } }
  }
  const candidates = options.faceSnap === false ? [] : findCompatibleFaces(project, selection, transform, options)
  if (transform.type === 'move') {
    const [snap] = candidates
    const delta = gridMove(transform)
    if (snap) delta[snap.axis] = snap.delta
    return { transform: { ...transform, delta }, ...(snap && { snap }) }
  }
  const snap = candidates.find((candidate) => validResizeCandidate(project, selection, transform.face, candidate))
  return { transform: { ...transform, delta: snap?.delta ?? snapGridDelta(transform.delta) }, ...(snap && { snap }) }
}
