import { Euler, Quaternion, Vector3 } from 'three'
import { getFinishedPartBounds } from './edgeBanding'
import type { Axis, PartV2, Position, RotationEdge } from './types'

const axes: Axis[] = ['x', 'y', 'z']
const center: Position = { x: 0, y: 0, z: 0 }
const rad = (degrees: number) => degrees * Math.PI / 180
const deg = (radians: number) => radians * 180 / Math.PI

export const rotationEdges: RotationEdge[] = axes.flatMap((axis) =>
  (['min', 'max'] as const).flatMap((first) =>
    (['min', 'max'] as const).map((second) => ({ axis, first, second }))))

export function sameRotationEdge(a?: RotationEdge, b?: RotationEdge): boolean {
  return a?.axis === b?.axis && a?.first === b?.first && a?.second === b?.second
}

export function getPivotOffset(part: PartV2): Position {
  const edge = part.rotationEdge
  if (!edge) return center
  const bounds = getFinishedPartBounds(part)
  const other = axes.filter((axis) => axis !== edge.axis)
  return Object.fromEntries(axes.map((axis) => {
    if (axis === edge.axis) return [axis, (bounds.min[axis] + bounds.max[axis]) / 2 - part.localPosition[axis]]
    const side = axis === other[0] ? edge.first : edge.second
    return [axis, bounds[side][axis] - part.localPosition[axis]]
  })) as unknown as Position
}

export function getPartOrientation(part: PartV2): Quaternion {
  const base = part.rotation ?? center
  const orientation = new Quaternion().setFromEuler(new Euler(rad(base.x), rad(base.y), rad(base.z), 'XYZ'))
  if (part.rotationEdge && part.edgeRotationAngle) {
    const axis = part.rotationEdge.axis
    const direction = new Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0)
    orientation.multiply(new Quaternion().setFromAxisAngle(direction, rad(part.edgeRotationAngle)))
  }
  return orientation
}

export function getPartPivotWorld(part: PartV2): Position {
  const pivot = getPivotOffset(part)
  return { x: part.localPosition.x + pivot.x, y: part.localPosition.y + pivot.y, z: part.localPosition.z + pivot.z }
}

export function changePartPivot(part: PartV2, edge?: RotationEdge): PartV2 {
  if (sameRotationEdge(part.rotationEdge, edge)) return part
  const oldPivot = getPivotOffset(part)
  const orientation = getPartOrientation(part)
  const oldRotated = new Vector3(oldPivot.x, oldPivot.y, oldPivot.z).applyQuaternion(orientation)
  const next = { ...part, rotationEdge: edge, edgeRotationAngle: edge ? 0 : undefined }
  const newPivot = getPivotOffset(next)
  const newRotated = new Vector3(newPivot.x, newPivot.y, newPivot.z).applyQuaternion(orientation)
  const euler = new Euler().setFromQuaternion(orientation, 'XYZ')
  return {
    ...next,
    rotation: { x: deg(euler.x), y: deg(euler.y), z: deg(euler.z) },
    localPosition: {
      x: part.localPosition.x + oldPivot.x - oldRotated.x - newPivot.x + newRotated.x,
      y: part.localPosition.y + oldPivot.y - oldRotated.y - newPivot.y + newRotated.y,
      z: part.localPosition.z + oldPivot.z - oldRotated.z - newPivot.z + newRotated.z,
    },
  }
}

export function roundAngle(value: number): number {
  const rounded = Number(value.toFixed(1))
  return rounded === 0 ? 0 : rounded
}
