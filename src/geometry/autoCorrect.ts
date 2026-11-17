import { getFinishedPartBounds } from '../domain/edgeBanding'
import { movePart, moveUnit } from '../domain/transforms'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { axes, getPlacementGeometry, hasBroadPhaseOverlap, signedOverlap, type Aabb } from './aabb'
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

function pairKey({ moving, target }: PlacementRelation): string {
  return JSON.stringify([moving.selection.unitId, moving.selection.partId, target.selection.unitId, target.selection.partId])
}

interface Candidate {
  axis: Axis
  coordinate: number
  movement: number
  targetId: string
  sourceId: string
}

const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

function findCandidates(
  { moving, targets }: ReturnType<typeof getPlacementGeometry>,
  partOffsets: ReadonlyMap<string, Aabb>, start: Position, fixedPosition: Position,
): Candidate[] {
  if (!moving) return []
  const candidates: Candidate[] = []
  for (const group of targets) {
    if (!hasBroadPhaseOverlap(moving.bounds, group.bounds, maxDistance)) continue
    for (const source of moving.parts) for (const target of group.parts) {
      const sourceId = source.selection.partId
      const targetId = target.selection.partId
      const offset = partOffsets.get(sourceId)!
      for (const axis of axes) {
        if (!axes.every((other) => other === axis || signedOverlap(source.bounds, target.bounds, other) > 0)) continue
        // Each opposing face bounds the interval where this pair interferes along the active axis.
        // Compute both endpoints directly in the domain command's coordinate space.
        const min = (target.bounds.min[axis] - fixedPosition[axis]) - offset.max[axis]
        const max = (target.bounds.max[axis] - fixedPosition[axis]) - offset.min[axis]
        for (const coordinate of [min, max]) {
          const movement = coordinate - start[axis]
          if (movement !== 0 && Math.abs(movement) <= maxDistance) {
            candidates.push({ axis, coordinate, movement, targetId, sourceId })
          }
        }
      }
    }
  }
  return candidates.sort((a, b) => Math.abs(a.movement) - Math.abs(b.movement)
    || axes.indexOf(a.axis) - axes.indexOf(b.axis) || Math.sign(a.movement) - Math.sign(b.movement)
    || compareId(a.targetId, b.targetId) || compareId(a.sourceId, b.sourceId))
}

export function findSafeCorrection(selection: Selection, project: FurnitureProjectV2): CorrectionResult {
  if (!selection) return { kind: 'unavailable', reason: 'no-interference' }
  const owner = project.units.find(({ id }) => id === selection.unitId)
  const part = selection.type === 'part' ? (owner?.parts ?? project.looseParts).find(({ id }) => id === selection.partId) : undefined
  const start = selection.type === 'unit' ? owner?.position : part?.localPosition
  if (!start) return { kind: 'unavailable', reason: 'no-interference' }

  const before = checkPlacement(project, selection)
  if (!before) return { kind: 'unavailable', reason: 'invalid-geometry' }
  if (!before.some(({ relation }) => relation.kind === 'interference')) return { kind: 'unavailable', reason: 'no-interference' }

  const fixedPosition = part ? owner?.position ?? origin : origin
  const partOffsets = new Map((part ? [{ ...part, localPosition: origin }] : owner?.parts ?? [])
    .map((source) => [source.id, getFinishedPartBounds(source)]))
  const candidates = findCandidates(getPlacementGeometry(project, selection), partOffsets, start, fixedPosition)
  const contacts = before.flatMap((pair) => pair.relation.kind === 'contact' ? [{ key: pairKey(pair), contact: pair.relation.contact }] : [])
  const tested = { x: new Set<number>(), y: new Set<number>(), z: new Set<number>() }
  for (const { axis, coordinate, movement } of candidates) {
    if (tested[axis].has(coordinate)) continue
    tested[axis].add(coordinate)
    const position = { ...start, [axis]: coordinate }
    const moved = selection.type === 'unit' ? moveUnit(project, selection.unitId, position) : movePart(project, selection, position)
    if (moved === project) continue

    const after = checkPlacement(moved, selection)
    if (!after || after.some(({ relation }) => relation.kind === 'interference')) continue
    const afterContacts = new Map(after.flatMap((pair) => pair.relation.kind === 'contact' ? [[pairKey(pair), pair.relation.contact] as const] : []))
    const preservesContacts = contacts.every(({ key, contact }) => {
      const next = afterContacts.get(key)
      return next && (contact.kind !== 'face' || (next.kind === 'face' && contact.axis === next.axis && contact.movingSide === next.movingSide))
    })
    if (!preservesContacts) continue

    const reachesFace = [...afterContacts.values()].some((contact) => contact.kind === 'face' && contact.axis === axis)
    if (reachesFace) return { kind: 'safe', position, delta: { ...origin, [axis]: movement }, project: moved }
  }

  return { kind: 'unavailable', reason: 'no-safe-position' }
}
