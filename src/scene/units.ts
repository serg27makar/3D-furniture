import { getFinishedUnitBounds } from '../domain/edgeBanding'
import type { PartV2, Position } from '../domain/types'

export function millimetersToSceneUnits(value: number): number {
  return value / 1000
}

export function sceneUnitsToMillimeters(value: number): number {
  return value * 1000
}

export function toScenePosition({ x, y, z }: Position): [number, number, number] {
  return [millimetersToSceneUnits(x), millimetersToSceneUnits(y), millimetersToSceneUnits(z)]
}

export function getUnitBounds(parts: readonly PartV2[]) {
  const bounds = getFinishedUnitBounds(parts)
  if (!bounds) return
  const { min, max } = bounds
  return {
    center: toScenePosition({ x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }),
    size: toScenePosition({ x: max.x - min.x, y: max.y - min.y, z: max.z - min.z }),
  }
}
