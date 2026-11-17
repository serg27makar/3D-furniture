import { getFinishedPartBounds } from '../domain/edgeBanding'
import { movePart, moveUnit } from '../domain/transforms'
import type { FurnitureProjectV2, Position, Selection } from '../domain/types'
import { axes } from './aabb'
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

export function findSafeCorrection(selection: Selection, project: FurnitureProjectV2): CorrectionResult {
  if (!selection) return { kind: 'unavailable', reason: 'no-interference' }
  const owner = project.units.find(({ id }) => id === selection.unitId)
  const part = selection.type === 'part' ? (owner?.parts ?? project.looseParts).find(({ id }) => id === selection.partId) : undefined
  const start = selection.type === 'unit' ? owner?.position : part?.localPosition
  if (!start) return { kind: 'unavailable', reason: 'no-interference' }

  const before = checkPlacement(project, selection)
  if (!before) return { kind: 'unavailable', reason: 'invalid-geometry' }
  const conflicts = before.filter(({ relation }) => relation.kind === 'interference')
  if (conflicts.length === 0) return { kind: 'unavailable', reason: 'no-interference' }

  const fixedPosition = part ? owner?.position ?? origin : origin
  const partOffsets = new Map((part ? [{ ...part, localPosition: origin }] : owner?.parts ?? [])
    .map((source) => [source.id, getFinishedPartBounds(source)]))
  const candidates = axes.flatMap((axis) => {
    let negative = Infinity
    let positive = -Infinity
    for (const { moving, target } of conflicts) {
      const offset = partOffsets.get(moving.selection.partId)!
      // Solve on the finished face in command coordinates to avoid canceling digits in a world-space delta.
      negative = Math.min(negative, (target.bounds.min[axis] - fixedPosition[axis]) - offset.max[axis])
      positive = Math.max(positive, (target.bounds.max[axis] - fixedPosition[axis]) - offset.min[axis])
    }
    // The furthest per-pair exit in each direction is the first face that can clear every conflict.
    return [
      { axis, coordinate: negative, movement: negative - start[axis], movingSide: 'max' },
      { axis, coordinate: positive, movement: positive - start[axis], movingSide: 'min' },
    ] as const
  }).filter(({ movement, movingSide }) => Math.abs(movement) <= maxDistance && (movingSide === 'max' ? movement < 0 : movement > 0))
  // Stable ties retain X, Y, Z order and prefer the negative direction within each axis.
  candidates.sort((a, b) => Math.abs(a.movement) - Math.abs(b.movement))

  const contacts = before.flatMap((pair) => pair.relation.kind === 'contact' ? [{ key: pairKey(pair), contact: pair.relation.contact }] : [])
  const conflictKeys = new Set(conflicts.map(pairKey))
  for (const { axis, coordinate, movement, movingSide } of candidates) {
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

    const reachesFace = [...afterContacts].some(([key, contact]) => conflictKeys.has(key)
      && contact.kind === 'face' && contact.axis === axis && contact.movingSide === movingSide)
    if (reachesFace) return { kind: 'safe', position, delta: { ...origin, [axis]: movement }, project: moved }
  }

  return { kind: 'unavailable', reason: 'no-safe-position' }
}
