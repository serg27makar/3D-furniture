import { getFinishedUnitBounds } from '../domain/edgeBanding'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { getSelectedPart } from '../editor/store'
import { beginTransformPreview } from './transformPreview'
import { millimetersToSceneUnits, snappedMillimeterDelta } from './units'

type MoveHandle = 'X' | 'Y' | 'Z' | 'XY' | 'XZ' | 'YZ' | 'XYZ'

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
    return target.position[axis] + snappedMillimeterDelta(proxy[axis] - proxyStart[axis])
  }
  return { x: coordinate('x'), y: coordinate('y'), z: coordinate('z') }
}

export function beginMoveDrag(
  target: MoveTarget, handle: MoveHandle, orbit: { enabled: boolean } | null,
  { proxyStart, onEnd }: { proxyStart?: Position; onEnd?: (committed: boolean) => void } = {},
) {
  const session = beginTransformPreview(orbit, onEnd)
  let lastPosition = target.position

  return {
    preview(proxy: Position): Position | undefined {
      if (!session.active) return
      const position = positionFromProxy(target, proxy, handle, proxyStart)
      if (position.x !== lastPosition.x || position.y !== lastPosition.y || position.z !== lastPosition.z) {
        const { selection } = target
        if (!session.apply((state, token) => {
          if (selection.type === 'unit') state.moveUnit(selection.unitId, position, token)
          else state.movePart(selection, position, token)
        })) return
        lastPosition = position
      }
      return {
        x: target.origin.x + millimetersToSceneUnits(position.x - target.position.x),
        y: target.origin.y + millimetersToSceneUnits(position.y - target.position.y),
        z: target.origin.z + millimetersToSceneUnits(position.z - target.position.z),
      }
    },
    commit: session.commit,
    cancel: session.cancel,
  }
}
