import { getFinishedPartBounds } from '../domain/edgeBanding'
import { rotationEdges } from '../domain/rotation'
import type { Axis, PartV2, Position, RotationEdge } from '../domain/types'

export function nearestRotationEdge(part: PartV2, point: Position, tolerance = 18): RotationEdge | undefined {
  const bounds = getFinishedPartBounds(part)
  const axes: Axis[] = ['x', 'y', 'z']
  let best: { edge: RotationEdge; distance: number } | undefined
  for (const edge of rotationEdges) {
    const other = axes.filter((axis) => axis !== edge.axis)
    const first = bounds[edge.first][other[0]] - part.localPosition[other[0]]
    const second = bounds[edge.second][other[1]] - part.localPosition[other[1]]
    const along = point[edge.axis] + part.localPosition[edge.axis]
    const overshoot = Math.max(bounds.min[edge.axis] - along, 0, along - bounds.max[edge.axis])
    const distance = Math.hypot(point[other[0]] - first, point[other[1]] - second, overshoot)
    if (distance <= tolerance && (!best || distance < best.distance)) best = { edge, distance }
  }
  return best?.edge
}
