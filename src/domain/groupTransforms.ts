import { Euler, Quaternion, Vector3 } from 'three'
import { axes, partAabb } from '../geometry/aabb'
import { hasRepresentableFinishedPartBounds } from './edgeBanding'
import { isPartV2 } from './migrateProject'
import { roundAngle } from './rotation'
import { getPivotOffset } from './rotation'
import type { PartSelection } from './transforms'
import type { FurnitureProjectV2, PartV2, Position } from './types'
import { isFinitePosition } from './validation'

const origin = { x: 0, y: 0, z: 0 }
const radians = (angle: number) => (angle % 360) * Math.PI / 180
const euler = (rotation: Position) => new Euler(radians(rotation.x), radians(rotation.y), radians(rotation.z), 'XYZ')

interface Target {
  part: PartV2
  offset: Position
  unitIndex: number
  partIndex: number
}

function targets(project: FurnitureProjectV2, selections: readonly PartSelection[]): Target[] {
  const result: Target[] = []
  const seen = new Set<string>()
  for (const { unitId, partId } of selections) {
    const unitIndex = unitId === undefined ? -1 : project.units.findIndex((unit) => unit.id === unitId)
    if (unitId !== undefined && unitIndex === -1) continue
    const unit = project.units[unitIndex]
    const parts = unit ? unit.parts : project.looseParts
    const partIndex = parts.findIndex((part) => part.id === partId)
    const key = JSON.stringify([unitIndex, partIndex])
    if (partIndex === -1 || seen.has(key)) continue
    seen.add(key)
    result.push({ part: parts[partIndex], offset: unit?.position ?? origin, unitIndex, partIndex })
  }
  return result
}

function transform(project: FurnitureProjectV2, selections: readonly PartSelection[], update: (target: Target, center: Vector3) => PartV2): FurnitureProjectV2 {
  const selected = targets(project, selections)
  if (!selected.length) return project
  const min = new Vector3(Infinity, Infinity, Infinity)
  const max = new Vector3(-Infinity, -Infinity, -Infinity)
  for (const { part, offset } of selected) {
    if (!isPartV2(part) || !isFinitePosition(offset)) throw new RangeError('Некоректна геометрія деталі')
    const bounds = partAabb(part, offset)
    for (const axis of axes) {
      min[axis] = Math.min(min[axis], bounds.min[axis])
      max[axis] = Math.max(max[axis], bounds.max[axis])
    }
  }
  const center = new Vector3(min.x / 2 + max.x / 2, min.y / 2 + max.y / 2, min.z / 2 + max.z / 2)
  const updates = selected.map((target) => {
    const part = update(target, center)
    if (!isPartV2(part) || !hasRepresentableFinishedPartBounds(part, target.offset)) throw new RangeError('Некоректна геометрія деталі')
    partAabb(part, target.offset)
    return part
  })
  if (updates.every((part, index) => part === selected[index].part)) return project
  const units = [...project.units]
  let looseParts = project.looseParts
  const copied = new Set<number>()
  selected.forEach((target, index) => {
    if (updates[index] === target.part) return
    if (target.unitIndex === -1) {
      if (looseParts === project.looseParts) looseParts = [...looseParts]
      looseParts[target.partIndex] = updates[index]
    } else {
      if (!copied.has(target.unitIndex)) {
        const unit = units[target.unitIndex]
        units[target.unitIndex] = { ...unit, parts: [...unit.parts] }
        copied.add(target.unitIndex)
      }
      units[target.unitIndex].parts[target.partIndex] = updates[index]
    }
  })
  return { ...project, units: copied.size ? units : project.units, looseParts }
}

function localPoint(target: Target, center: Vector3, apply: (point: Vector3) => Vector3): Position {
  const { localPosition } = target.part
  const point = new Vector3(localPosition.x, localPosition.y, localPosition.z)
    .add(new Vector3(target.offset.x, target.offset.y, target.offset.z)).sub(center)
  point.copy(apply(point)).add(center).sub(new Vector3(target.offset.x, target.offset.y, target.offset.z))
  return { x: point.x, y: point.y, z: point.z }
}

export function moveGroup(project: FurnitureProjectV2, selections: readonly PartSelection[], delta: Position): FurnitureProjectV2 {
  if (!isFinitePosition(delta)) throw new RangeError('Некоректний вектор переміщення')
  return transform(project, selections, ({ part }) => {
    if (axes.every((axis) => delta[axis] === 0)) return part
    return { ...part, localPosition: { x: part.localPosition.x + delta.x, y: part.localPosition.y + delta.y, z: part.localPosition.z + delta.z } }
  })
}

export function rotateGroup(project: FurnitureProjectV2, selections: readonly PartSelection[], rotation: Position): FurnitureProjectV2 {
  if (!isFinitePosition(rotation)) throw new RangeError('Некоректне обертання')
  const quaternion = new Quaternion().setFromEuler(euler(rotation))
  return transform(project, selections, (target, center) => {
    if (axes.every((axis) => rotation[axis] % 360 === 0)) return target.part
    const orientation = quaternion.clone().multiply(new Quaternion().setFromEuler(euler(target.part.rotation ?? origin)))
    const result = new Euler().setFromQuaternion(orientation, 'XYZ')
    const pivot = getPivotOffset(target.part)
    const pivotTarget = { ...target, part: { ...target.part, localPosition: {
      x: target.part.localPosition.x + pivot.x, y: target.part.localPosition.y + pivot.y, z: target.part.localPosition.z + pivot.z,
    } } }
    const nextPivot = localPoint(pivotTarget, center, (point) => point.applyQuaternion(quaternion))
    return { ...target.part, localPosition: { x: nextPivot.x - pivot.x, y: nextPivot.y - pivot.y, z: nextPivot.z - pivot.z }, rotation: { x: roundAngle(result.x * 180 / Math.PI), y: roundAngle(result.y * 180 / Math.PI), z: roundAngle(result.z * 180 / Math.PI) } }
  })
}

export function scaleGroup(project: FurnitureProjectV2, selections: readonly PartSelection[], factor: number): FurnitureProjectV2 {
  if (!Number.isFinite(factor) || factor <= 0) throw new RangeError('Некоректний масштаб')
  return transform(project, selections, (target, center) => {
    if (factor === 1) return target.part
    const { part } = target
    return {
      ...part,
      localPosition: localPoint(target, center, (point) => point.multiplyScalar(factor)),
      dimensions: { width: part.dimensions.width * factor, height: part.dimensions.height * factor, depth: part.dimensions.depth * factor },
      edgeBanding: { ...part.edgeBanding, thickness: part.edgeBanding.thickness * factor },
      materialThicknessOverride: true,
    }
  })
}
