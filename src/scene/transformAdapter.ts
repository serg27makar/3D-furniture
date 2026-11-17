import { getFinishedUnitBounds } from '../domain/edgeBanding'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { getSelectedPart, useEditorStore } from '../editor/store'
import { millimetersToSceneUnits, sceneUnitsToMillimeters } from './units'

type MoveHandle = 'X' | 'Y' | 'Z' | 'XY' | 'XZ' | 'YZ' | 'XYZ'
const gridStep = 10

export interface MoveTarget {
  selection: NonNullable<Selection>
  position: Position
  origin: Position
}

export function getMoveTarget(project: FurnitureProjectV2, selection: Selection): MoveTarget | undefined {
  if (!selection) return
  const owner = project.units.find(({ id }) => id === selection.unitId)
  if (selection.type === 'unit') {
    if (!owner) return
    const bounds = getFinishedUnitBounds(owner.parts)
    const origin = (axis: Axis) => millimetersToSceneUnits(owner.position[axis]
      + (bounds ? (bounds.min[axis] + bounds.max[axis]) / 2 : 0))
    return { selection, position: owner.position, origin: { x: origin('x'), y: origin('y'), z: origin('z') } }
  }

  const part = getSelectedPart(project, selection)
  if (!part) return
  const origin = (axis: Axis) => millimetersToSceneUnits(part.localPosition[axis] + (owner?.position[axis] ?? 0))
  return { selection, position: part.localPosition, origin: { x: origin('x'), y: origin('y'), z: origin('z') } }
}

export function positionFromProxy(target: MoveTarget, proxy: Position, handle: MoveHandle, proxyStart = target.origin): Position {
  const coordinate = (axis: Axis) => {
    if (!handle.includes(axis.toUpperCase())) return target.position[axis]
    const delta = sceneUnitsToMillimeters(proxy[axis] - proxyStart[axis])
    // Round halfway steps away from zero and absorb scene-unit conversion noise at the boundary.
    const steps = Math.round((Math.abs(delta) + 1e-9) / gridStep)
    return target.position[axis] + Math.sign(delta) * steps * gridStep
  }
  return { x: coordinate('x'), y: coordinate('y'), z: coordinate('z') }
}

export function beginMoveDrag(
  target: MoveTarget, handle: MoveHandle, orbit: { enabled: boolean } | null,
  { proxyStart, onEnd }: { proxyStart?: Position; onEnd?: (committed: boolean) => void } = {},
) {
  const state = useEditorStore.getState
  const token = state().beginPreview()
  const orbitWasEnabled = orbit?.enabled ?? false
  if (orbit) orbit.enabled = false
  let active = true
  let lastPosition = target.position

  const finish = (commit: boolean) => {
    if (!active) return
    active = false
    unsubscribe()
    try {
      if (commit) state().commitPreview(token)
      else state().cancelPreview(token)
    } finally {
      if (orbit) orbit.enabled = orbitWasEnabled
      onEnd?.(commit)
    }
  }

  const unsubscribe = useEditorStore.subscribe(({ preview }) => {
    if (preview?.token !== token) finish(false)
  })

  return {
    preview(proxy: Position): Position | undefined {
      if (!active) return
      try {
        const position = positionFromProxy(target, proxy, handle, proxyStart)
        if (position.x !== lastPosition.x || position.y !== lastPosition.y || position.z !== lastPosition.z) {
          if (target.selection.type === 'unit') state().moveUnit(target.selection.unitId, position, token)
          else state().movePart(target.selection, position, token)
          if (!active) return
          const { error } = state()
          if (error) {
            finish(false)
            state().setError(error)
            return
          }
          lastPosition = position
        }
        return {
          x: target.origin.x + millimetersToSceneUnits(position.x - target.position.x),
          y: target.origin.y + millimetersToSceneUnits(position.y - target.position.y),
          z: target.origin.z + millimetersToSceneUnits(position.z - target.position.z),
        }
      } catch (error) {
        finish(false)
        throw error
      }
    },
    commit: () => finish(true),
    cancel: () => finish(false),
  }
}
