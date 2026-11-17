import { getFinishedUnitBounds } from '../domain/edgeBanding'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { getSelectedPart, useEditorStore } from '../editor/store'
import { axes } from '../geometry/aabb'
import { snapTransform, type FaceCandidate } from '../geometry/snapping'
import { beginTransformPreview, sameFaceSnap } from './transformPreview'
import { millimetersToSceneUnits, sceneUnitsToMillimeters } from './units'

const moveHandles = ['X', 'Y', 'Z', 'XY', 'XZ', 'YZ', 'XYZ'] as const
type MoveHandle = typeof moveHandles[number]

export function isMoveHandle(value: unknown): value is MoveHandle {
  return moveHandles.some((handle) => handle === value)
}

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

export function beginMoveDrag(
  target: MoveTarget, handle: MoveHandle, orbit: { enabled: boolean } | null,
  { proxyStart = target.origin, onEnd }: { proxyStart?: Position; onEnd?: (committed: boolean) => void } = {},
) {
  const session = beginTransformPreview('move', orbit, onEnd)
  const activeAxes = axes.filter((axis) => handle.includes(axis.toUpperCase()))
  const { selection } = target
  let lastPosition = target.position
  let lastSnap: FaceCandidate | undefined

  return {
    preview(proxy: Position): Position | undefined {
      if (!session.active) return
      const { transform, snap } = snapTransform(session.startProject, selection, {
        type: 'move', axes: activeAxes, delta: {
          x: sceneUnitsToMillimeters(proxy.x - proxyStart.x),
          y: sceneUnitsToMillimeters(proxy.y - proxyStart.y),
          z: sceneUnitsToMillimeters(proxy.z - proxyStart.z),
        },
      }, { faceSnap: useEditorStore.getState().faceSnap })
      if (!transform) {
        session.cancel()
        return
      }
      const position = transform.position ?? {
        x: target.position.x + transform.delta.x,
        y: target.position.y + transform.delta.y,
        z: target.position.z + transform.delta.z,
      }
      if (position.x !== lastPosition.x || position.y !== lastPosition.y || position.z !== lastPosition.z || !sameFaceSnap(lastSnap, snap)) {
        if (!session.apply((state, token) => selection.type === 'unit'
          ? state.moveUnit(selection.unitId, position, token, snap)
          : state.movePart(selection, position, token, snap))) return
        lastPosition = position
        lastSnap = snap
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
