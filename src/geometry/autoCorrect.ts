import { getFinishedPartBounds } from '../domain/edgeBanding'
import { movePart, moveUnit } from '../domain/transforms'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { axes, coordinateRoundoff, getPlacementGeometry, hasBroadPhaseOverlap, signedOverlap, type Aabb } from './aabb'
import { analyzePlacement, type PlacementRelation } from './relations'

const origin: Position = { x: 0, y: 0, z: 0 }
const maxDistance = 500

export type CorrectionResult =
  | { kind: 'safe'; position: Position; delta: Position; project: FurnitureProjectV2 }
  | { kind: 'unavailable'; reason: 'no-interference' | 'no-safe-position' | 'invalid-geometry' }

function checkPlacement(project: FurnitureProjectV2, selection: Selection): PlacementRelation[] | undefined {
  try {
    return analyzePlacement(project, selection)
  } catch (error) {
    // Finite stored coordinates can still overflow when constructing finished world bounds.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

interface Candidate {
  axis: Axis
  coordinate: number
  movement: number
  targetId: string
  sourceId: string
}

const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

interface AxisSearch {
  candidates: Candidate[]
  blocked: { min: number; max: number }[]
}

function collectSearch(
  { moving, targets }: ReturnType<typeof getPlacementGeometry>,
  partOffsets: ReadonlyMap<string, Aabb>, start: Position, fixedPosition: Position,
) {
  const search: Record<Axis, AxisSearch> = {
    x: { candidates: [], blocked: [] },
    y: { candidates: [], blocked: [] },
    z: { candidates: [], blocked: [] },
  }
  let hasInterference = false
  if (!moving) return { search, hasInterference }
  for (const group of targets) {
    if (!hasBroadPhaseOverlap(moving.bounds, group.bounds, maxDistance)) continue
    for (const source of moving.parts) for (const target of group.parts) {
      const sourceId = source.selection.partId
      const targetId = target.selection.partId
      const offset = partOffsets.get(sourceId)!
      const a = source.bounds
      const b = target.bounds
      const overlap = { x: signedOverlap(a, b, 'x'), y: signedOverlap(a, b, 'y'), z: signedOverlap(a, b, 'z') }
      hasInterference ||= overlap.x > 0 && overlap.y > 0 && overlap.z > 0
      for (const axis of axes) {
        if (!axes.every((other) => other === axis || overlap[other] > 0)) continue
        // Each opposing face bounds the interval where this pair interferes along the active axis.
        // Compute both endpoints directly in the domain command's coordinate space.
        const min = (b.min[axis] - fixedPosition[axis]) - offset.max[axis]
        const max = (b.max[axis] - fixedPosition[axis]) - offset.min[axis]
        if (min - start[axis] > maxDistance || max - start[axis] < -maxDistance) continue
        const { candidates, blocked } = search[axis]
        for (const coordinate of [min, max]) {
          const movement = coordinate - start[axis]
          if (movement !== 0 && Math.abs(movement) <= maxDistance) {
            candidates.push({ axis, coordinate, movement, targetId, sourceId })
          }
        }

        // Reserve a roundoff margin for computing the endpoints and rebuilding bounds after a move.
        // Exact validation decides candidates near the interval edges or with very narrow bounds.
        const margin = 8 * coordinateRoundoff(a, b, axis, a.min[axis], a.max[axis], b.min[axis], b.max[axis],
          offset.min[axis], offset.max[axis], fixedPosition[axis], start[axis], maxDistance)
        if (a.max[axis] - a.min[axis] > margin && b.max[axis] - b.min[axis] > margin && min + margin < max - margin) {
          blocked.push({ min: min + margin, max: max - margin })
        }
      }
    }
  }
  return { search, hasInterference }
}

function viableCandidates({ candidates, blocked }: AxisSearch): Candidate[] {
  candidates.sort((a, b) => a.coordinate - b.coordinate)
  blocked.sort((a, b) => a.min - b.min)
  // Sweep all intervals once. A direction covered through the search limit contributes no candidates.
  let index = 0
  let farthest = -Infinity
  return candidates.filter(({ coordinate }) => {
    while (index < blocked.length && blocked[index].min < coordinate) {
      farthest = Math.max(farthest, blocked[index].max)
      index++
    }
    return coordinate >= farthest
  })
}

function byPreference(a: Candidate, b: Candidate): number {
  return Math.abs(a.movement) - Math.abs(b.movement)
    || axes.indexOf(a.axis) - axes.indexOf(b.axis) || Math.sign(a.movement) - Math.sign(b.movement)
    || compareId(a.targetId, b.targetId) || compareId(a.sourceId, b.sourceId)
}

export function findSafeCorrection(selection: Selection, project: FurnitureProjectV2): CorrectionResult {
  if (!selection) return { kind: 'unavailable', reason: 'no-interference' }
  const owner = project.units.find(({ id }) => id === selection.unitId)
  const part = selection.type === 'part' ? (owner?.parts ?? project.looseParts).find(({ id }) => id === selection.partId) : undefined
  const start = selection.type === 'unit' ? owner?.position : part?.localPosition
  if (!start) return { kind: 'unavailable', reason: 'no-interference' }

  let geometry: ReturnType<typeof getPlacementGeometry>
  try {
    geometry = getPlacementGeometry(project, selection)
  } catch (error) {
    if (error instanceof RangeError) return { kind: 'unavailable', reason: 'invalid-geometry' }
    throw error
  }

  const fixedPosition = part ? owner?.position ?? origin : origin
  const partOffsets = new Map((part ? [{ ...part, localPosition: origin }] : owner?.parts ?? [])
    .map((source) => [source.id, getFinishedPartBounds(source)]))
  const { search, hasInterference } = collectSearch(geometry, partOffsets, start, fixedPosition)
  if (!hasInterference) return { kind: 'unavailable', reason: 'no-interference' }
  const candidates = axes.flatMap((axis) => viableCandidates(search[axis])).sort(byPreference)
  const tested = { x: new Set<number>(), y: new Set<number>(), z: new Set<number>() }
  for (const { axis, coordinate, movement } of candidates) {
    if (tested[axis].has(coordinate)) continue
    tested[axis].add(coordinate)
    const position = { ...start, [axis]: coordinate }
    const moved = selection.type === 'unit' ? moveUnit(project, selection.unitId, position) : movePart(project, selection, position)
    if (moved === project) continue

    const after = checkPlacement(moved, selection)
    if (!after || after.some(({ relation }) => relation.kind === 'interference')) continue
    const reachesFace = after.some(({ relation }) => relation.kind === 'contact'
      && relation.contact.kind === 'face' && relation.contact.axis === axis)
    if (reachesFace) return { kind: 'safe', position, delta: { ...origin, [axis]: movement }, project: moved }
  }

  return { kind: 'unavailable', reason: 'no-safe-position' }
}
