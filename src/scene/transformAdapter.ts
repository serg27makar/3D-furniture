import { getFinishedUnitBounds } from '../domain/edgeBanding'
import { moveGroup, rotateGroup } from '../domain/groupTransforms'
import { roundAngle } from '../domain/rotation'
import { getPartOrientation, getPartPivotWorld } from '../domain/rotation'
import { Quaternion } from 'three'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import type { PartSelection } from '../domain/transforms'
import { getSelectedPart, useEditorStore } from '../editor/store'
import { axes, partAabb } from '../geometry/aabb'
import { snapTransform, type FaceCandidate } from '../geometry/snapping'
import { beginTransformPreview, sameFaceSnap } from './transformPreview'
import { getSceneBox, millimetersToSceneUnits, sceneUnitsToMillimeters, toScenePosition } from './units'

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

export function getRotationOrigin(project: FurnitureProjectV2, selection: Selection): Position | undefined {
  const part = getSelectedPart(project, selection)
  if (!part) return
  const pivot = getPartPivotWorld(part)
  const owner = project.units.find((unit) => unit.id === selection?.unitId)
  const [x, y, z] = toScenePosition({ x: pivot.x + (owner?.position.x ?? 0), y: pivot.y + (owner?.position.y ?? 0), z: pivot.z + (owner?.position.z ?? 0) })
  return { x, y, z }
}

export function getMoveTarget(project: FurnitureProjectV2, selection: Selection, selectedParts: readonly PartSelection[] = []): MoveTarget | undefined {
  if (!selection) return
  if (selectedParts.length > 1) {
    const min = { x: Infinity, y: Infinity, z: Infinity }
    const max = { x: -Infinity, y: -Infinity, z: -Infinity }
    for (const item of selectedParts) {
      const part = getSelectedPart(project, item)
      if (!part) return
      const offset = project.units.find((unit) => unit.id === item.unitId)?.position
      const bounds = partAabb(part, offset)
      for (const axis of axes) { min[axis] = Math.min(min[axis], bounds.min[axis]); max[axis] = Math.max(max[axis], bounds.max[axis]) }
    }
    const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
    return { selection, position: center, origin: { x: millimetersToSceneUnits(center.x), y: millimetersToSceneUnits(center.y), z: millimetersToSceneUnits(center.z) } }
  }
  const owner = project.units.find(({ id }) => id === selection.unitId)
  if (selection.type === 'unit') {
    if (!owner) return
    const bounds = getFinishedUnitBounds(owner.parts)
    const [x, y, z] = bounds ? getSceneBox(bounds, owner.position).center : toScenePosition(owner.position)
    return { selection, position: owner.position, origin: { x, y, z } }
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
  const group = useEditorStore.getState().selectedParts.length > 1
  let lastPosition = target.position
  let lastSnap: FaceCandidate | undefined

  return {
    preview(proxy: Position): Position | undefined {
      if (!session.active) return
      if (group) {
        const delta = { x: sceneUnitsToMillimeters(proxy.x - proxyStart.x), y: sceneUnitsToMillimeters(proxy.y - proxyStart.y), z: sceneUnitsToMillimeters(proxy.z - proxyStart.z) }
        for (const axis of axes) if (!activeAxes.includes(axis)) delta[axis] = 0
        if (!session.apply((state, token) => state.transformGroup((project, parts) => moveGroup(project, parts, delta), token))) return
        return { x: target.origin.x + millimetersToSceneUnits(delta.x), y: target.origin.y + millimetersToSceneUnits(delta.y), z: target.origin.z + millimetersToSceneUnits(delta.z) }
      }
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

export function beginRotateDrag(orbit: { enabled: boolean } | null, onEnd?: (committed: boolean) => void) {
  const session = beginTransformPreview('rotate', orbit, onEnd)
  const selection = useEditorStore.getState().selection
  const group = useEditorStore.getState().selectedParts.length > 1
  const initial = group ? { x: 0, y: 0, z: 0 } : getSelectedPart(session.startProject, selection)?.rotation ?? { x: 0, y: 0, z: 0 }
  const part = group ? undefined : getSelectedPart(session.startProject, selection)
  const edge = part?.rotationEdge
  const base = part && edge ? getPartOrientation({ ...part, edgeRotationAngle: 0 }) : undefined
  let lastEdgeAngle = part?.edgeRotationAngle ?? 0
  let last = initial
  return {
    preview(rotation: Position, quaternion?: Quaternion) {
      if (!session.active || selection?.type !== 'part') return
      if (edge && base && quaternion) {
        const relative = base.clone().invert().multiply(quaternion)
        const component = relative[edge.axis]
        const wrapped = 2 * Math.atan2(component, relative.w) * 180 / Math.PI
        const angle = roundAngle(wrapped + 360 * Math.round((lastEdgeAngle - wrapped) / 360))
        if (angle !== lastEdgeAngle) {
          if (!session.apply((state, token) => state.updateSelected({ edgeRotationAngle: angle }, token))) return
          lastEdgeAngle = angle
        }
        return
      }
      const degrees = { x: roundAngle(rotation.x * 180 / Math.PI), y: roundAngle(rotation.y * 180 / Math.PI), z: roundAngle(rotation.z * 180 / Math.PI) }
      if (axes.some((axis) => Math.abs(degrees[axis] - last[axis]) > 1e-8)) {
        if (!session.apply((state, token) => group
          ? state.transformGroup((project, parts) => rotateGroup(project, parts, degrees), token)
          : state.updateSelected({ rotation: degrees }, token))) return
        last = degrees
      }
    },
    commit: session.commit,
    cancel: session.cancel,
  }
}
