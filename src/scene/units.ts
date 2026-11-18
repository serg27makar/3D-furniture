import { getFinishedUnitBounds } from '../domain/edgeBanding'
import type { Axis, PartV2, Position } from '../domain/types'

export function millimetersToSceneUnits(value: number): number {
  return value / 1000
}

export function sceneUnitsToMillimeters(value: number): number {
  return value * 1000
}

export function toScenePosition({ x, y, z }: Position): [number, number, number] {
  return [millimetersToSceneUnits(x), millimetersToSceneUnits(y), millimetersToSceneUnits(z)]
}

export function getSceneBox({ min, max }: { min: Position; max: Position }, offset?: Position) {
  const midpoint = (axis: Axis) => min[axis] / 2 + max[axis] / 2 + (offset?.[axis] ?? 0)
  const span = (low: number, high: number) => {
    // Subtract before scaling for close endpoints, but scale first if their span overflows.
    const distance = high - low
    return Number.isFinite(distance) ? millimetersToSceneUnits(distance)
      : millimetersToSceneUnits(high) - millimetersToSceneUnits(low)
  }
  const size: [number, number, number] = [span(min.x, max.x), span(min.y, max.y), span(min.z, max.z)]
  return {
    center: toScenePosition({ x: midpoint('x'), y: midpoint('y'), z: midpoint('z') }),
    size,
  }
}

export function getUnitBounds(parts: readonly PartV2[]) {
  const bounds = getFinishedUnitBounds(parts)
  return bounds && getSceneBox(bounds)
}
