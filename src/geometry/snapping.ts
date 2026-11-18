import { getFinishedPartBounds } from '../domain/edgeBanding'
import { movePart, moveUnit, resizePartFace, resizeUnitFace } from '../domain/transforms'
import type { PartFace } from '../domain/transforms'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { isFinitePosition } from '../domain/validation'
import { axes, axisRoundoff, coordinateRoundoff, getPlacementGeometry, hasBroadPhaseOverlap, roundoff, signedOverlap, translateAabb } from './aabb'
import type { Aabb, BoundedPart, PlacementOptions } from './aabb'

export const GRID_STEP = 10
export const FACE_SNAP_TOLERANCE = 15
const sides = ['min', 'max'] as const

export interface MoveTransform {
  type: 'move'
  axes: readonly Axis[]
  /** Translation relative to the drag start, in mm. */
  delta: Position
  /** Face-snapped position for preview and commit. Child parts use unit-local coordinates; other entities use world coordinates. */
  position?: Position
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
  /** Difference between the two face coordinates at the drag start. */
  delta: number
  projectedArea: number
}

export interface SnapOptions extends PlacementOptions {
  faceSnap?: boolean
}

export function snapGridDelta(delta: number): number {
  if (!Number.isFinite(delta)) throw new RangeError('Grid delta must be finite')
  const magnitude = Math.abs(delta)
  // Match the pointer adapter's roundoff allowance when converting scene units to millimeters.
  const snapped = Math.round((magnitude + 1e-9) / GRID_STEP) * GRID_STEP
  return snapped === 0 ? 0 : Math.sign(delta) * snapped
}

function validGesture(transform: SnapTransform): boolean {
  if (transform.type === 'move') {
    return transform.axes.every((axis) => axes.includes(axis) && Number.isFinite(transform.delta[axis]))
  }
  return axes.includes(transform.face.axis) && sides.includes(transform.face.side) && Number.isFinite(transform.delta)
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

function faceDelta(a: Aabb, aSide: PartFace['side'], b: Aabb, bSide: PartFace['side'], axis: Axis): number {
  const from = a[aSide][axis]
  const to = b[bSide][axis]
  const delta = to - from
  return Math.abs(delta) <= coordinateRoundoff(a, b, axis, from, to) ? 0 : delta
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
  const uncertainty = bounds.uncertainty ?? { x: 0, y: 0, z: 0 }
  return {
    min: { ...bounds.min, [axis]: Math.min(pointer, anchor) },
    max: { ...bounds.max, [axis]: Math.max(pointer, anchor) },
    uncertainty: { ...uncertainty, [axis]: uncertainty[axis] + roundoff(bounds[side][axis], delta) },
  }
}

/** Candidate proximity uses the raw pointer on its axis and the final grid delta on the other axes. */
export function findCompatibleFaces(
  project: FurnitureProjectV2, selection: Selection, transform: SnapTransform, options: PlacementOptions = {},
): FaceCandidate[] {
  if (!validGesture(transform)) return []
  if (transform.type === 'resize' && thicknessFace(project, selection, transform.face)) return []
  const { moving, targets } = getPlacementGeometry(project, selection, options)
  if (!moving) return []

  const candidates: FaceCandidate[] = []
  const active = transform.type === 'move' ? transform.axes : [transform.face.axis]
  const grid = transform.type === 'move' ? gridMove(transform) : { x: 0, y: 0, z: 0 }
  for (const axis of axes) {
    if (!active.includes(axis)) continue
    const raw = transform.type === 'move' ? transform.delta[axis] : transform.delta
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
          const movingOuter = faceDelta(source.bounds, movingSide, moving.bounds, movingSide, axis) === 0
          if (transform.type === 'resize' && !movingOuter) continue
          for (const targetSide of sides) {
            const to = target.bounds[targetSide][axis]
            const kind = movingSide === targetSide ? 'alignment' : 'contact'
            const targetOuter = faceDelta(target.bounds, targetSide, group.bounds, targetSide, axis) === 0
            if (!projected.overlaps && (kind === 'contact' || !movingOuter || !targetOuter)) continue
            const delta = faceDelta(source.bounds, movingSide, target.bounds, targetSide, axis)
            const correction = delta - raw
            if (!Number.isFinite(delta) || Math.abs(correction) > FACE_SNAP_TOLERANCE
              + coordinateRoundoff(source.bounds, target.bounds, axis, from, to, raw)) continue
            candidates.push({ kind, axis, movingSide, targetSide, moving: source, target, correction, delta, projectedArea: projected.area })
          }
        }
      }
    }
  }
  const ordered = candidates.sort(compareCandidates)
  return transform.type === 'resize'
    ? ordered.filter((candidate) => validResizeCandidate(project, selection, transform.face, candidate)) : ordered
}

function tryResize(project: FurnitureProjectV2, selection: Selection, face: PartFace, delta: number): FurnitureProjectV2 | undefined {
  if (!selection) return
  try {
    const resized = selection.type === 'unit'
      ? resizeUnitFace(project, selection.unitId, face, delta)
      : resizePartFace(project, selection, face, delta)
    if (delta === 0 || resized !== project) return resized
  } catch {
    // The domain rejects degenerate parts and unsupported or out-of-range dimensions.
    return
  }
}

function validResizeCandidate(project: FurnitureProjectV2, selection: Selection, face: PartFace, candidate: FaceCandidate): boolean {
  const resized = tryResize(project, selection, face, candidate.delta)
  return !!resized && matchesCandidate(resized, selection, candidate)
}

function matchesCandidate(project: FurnitureProjectV2, selection: Selection, candidate: FaceCandidate): boolean {
  const { axis, movingSide, targetSide, target } = candidate
  const { moving } = getPlacementGeometry(project, selection, { exclude: () => true })
  const part = moving?.parts.find(({ selection }) => selection.partId === candidate.moving.selection.partId)
  if (!part || faceDelta(part.bounds, movingSide, target.bounds, targetSide, axis) !== 0) return false
  const projected = projection(part.bounds, target.bounds, axis)
  return projected.overlaps || (candidate.kind === 'alignment' && candidate.projectedArea === 0 && projected.nearby)
}

function resolveMovePosition(
  project: FurnitureProjectV2, selection: NonNullable<Selection>, grid: Position, candidate: FaceCandidate,
): Position | undefined {
  const owner = project.units.find(({ id }) => id === selection.unitId)
  const part = (owner?.parts ?? project.looseParts).find(({ id }) => id === candidate.moving.selection.partId)
  if (!part) return
  const start = selection.type === 'unit' ? owner?.position : part.localPosition
  if (!start) return
  const position = { x: start.x + grid.x, y: start.y + grid.y, z: start.z + grid.z }
  const { axis, movingSide, targetSide, target } = candidate

  if (candidate.delta === 0) {
    position[axis] = start[axis]
  } else {
    // Solve in the coordinate space of the domain command. Adding a long drag to its start can cancel digits.
    const movingPart = selection.type === 'unit' ? part : { ...part, localPosition: { x: 0, y: 0, z: 0 } }
    const offset = getFinishedPartBounds(movingPart)[movingSide][axis]
    const fixedOwner = selection.type === 'part' ? (owner?.position[axis] ?? 0) : 0
    position[axis] = (target.bounds[targetSide][axis] - fixedOwner) - offset
  }

  if (!isFinitePosition(position)) return
  const moved = selection.type === 'unit'
    ? moveUnit(project, selection.unitId, position) : movePart(project, selection, position)
  if (matchesCandidate(moved, selection, candidate)) return position
}

export type SnapResult<T extends SnapTransform> =
  | { transform: T; snap?: FaceCandidate; reason?: never }
  | { transform?: undefined; snap?: undefined; reason: 'invalid-input' | 'invalid-resize' }

export function snapTransform(project: FurnitureProjectV2, selection: Selection, transform: MoveTransform, options?: SnapOptions): SnapResult<MoveTransform>
export function snapTransform(project: FurnitureProjectV2, selection: Selection, transform: ResizeTransform, options?: SnapOptions): SnapResult<ResizeTransform>
export function snapTransform(project: FurnitureProjectV2, selection: Selection, transform: SnapTransform, options?: SnapOptions): SnapResult<SnapTransform>
/** Choose one face per gesture and keep all other active axes on the grid. Commit this exact result. */
export function snapTransform(
  project: FurnitureProjectV2, selection: Selection, transform: SnapTransform, options: SnapOptions = {},
): SnapResult<SnapTransform> {
  if (!validGesture(transform)) return { reason: 'invalid-input' }
  if (transform.type === 'resize' && thicknessFace(project, selection, transform.face)) {
    return { transform: { ...transform, delta: 0 } }
  }
  const candidates = options.faceSnap === false ? [] : findCompatibleFaces(project, selection, transform, options)
  if (transform.type === 'move') {
    const delta = gridMove(transform)
    const grid: MoveTransform = { type: 'move', axes: transform.axes, delta }
    if (selection) {
      let stationary: SnapResult<MoveTransform> | undefined
      for (const snap of candidates) {
        if (stationary?.snap?.axis === snap.axis) continue
        const position = resolveMovePosition(project, selection, delta, snap)
        if (!position) continue
        const result = { transform: { ...grid, delta: { ...delta, [snap.axis]: snap.delta }, position }, snap }
        // A joint already at the drag start and on the grid can yield to a capture on another axis.
        if (transform.axes.length === 1 || snap.delta !== 0 || delta[snap.axis] !== 0) return result
        stationary ??= result
      }
      if (stationary) return stationary
    }
    return { transform: grid }
  }
  const [snap] = candidates
  if (snap) return { transform: { ...transform, delta: snap.delta }, snap }
  const grid = snapGridDelta(transform.delta)
  if (tryResize(project, selection, transform.face, grid)) return { transform: { ...transform, delta: grid } }
  return { reason: 'invalid-resize' }
}
