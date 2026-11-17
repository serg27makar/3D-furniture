import type { PartV2, Position } from '../domain/types'

export function millimetersToSceneUnits(value: number): number {
  return value / 1000
}

export function sceneUnitsToMillimeters(value: number): number {
  return value * 1000
}

export function snappedMillimeterDelta(sceneDelta: number): number {
  const millimeters = sceneUnitsToMillimeters(sceneDelta)
  // Round halfway steps away from zero and absorb conversion noise at the boundary.
  return Math.sign(millimeters) * Math.round((Math.abs(millimeters) + 1e-9) / 10) * 10
}

export function toScenePosition({ x, y, z }: Position): [number, number, number] {
  return [millimetersToSceneUnits(x), millimetersToSceneUnits(y), millimetersToSceneUnits(z)]
}

export function getUnitBounds(parts: Pick<PartV2, 'localPosition' | 'dimensions'>[]) {
  if (parts.length === 0) return
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const { localPosition, dimensions } of parts) {
    const center = toScenePosition(localPosition)
    const halfSize = [dimensions.width, dimensions.height, dimensions.depth].map((length) => millimetersToSceneUnits(length) / 2)
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], center[axis] - halfSize[axis])
      max[axis] = Math.max(max[axis], center[axis] + halfSize[axis])
    }
  }
  return {
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] as [number, number, number],
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as [number, number, number],
  }
}
