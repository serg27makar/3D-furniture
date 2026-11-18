import { Html, Line } from '@react-three/drei'
import { Vector3 } from 'three'
import type { Position } from '../domain/types'
import { axes, type Aabb } from '../geometry/aabb'
import type { PlacementFeedback } from './feedbackModel'
import { toScenePosition } from './units'

function worldPoint(position: Position): Vector3 {
  return new Vector3(...toScenePosition(position))
}

function faceOutline(bounds: Aabb) {
  const [u, v] = axes.filter((axis) => bounds.min[axis] !== bounds.max[axis])
  return [
    bounds.min, { ...bounds.min, [u]: bounds.max[u] }, bounds.max,
    { ...bounds.min, [v]: bounds.max[v] }, bounds.min,
  ].map(worldPoint)
}

function gapDimension(from: Vector3, to: Vector3) {
  const direction = to.clone().sub(from).normalize()
  const up = Math.abs(direction.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
  const tick = up.addScaledVector(direction, -up.dot(direction)).setLength(0.008)
  return [
    from, to, from.clone().sub(tick), from.clone().add(tick), to.clone().sub(tick), to.clone().add(tick),
  ]
}

export function SnapFeedback({ feedback }: { feedback: PlacementFeedback | undefined }) {
  if (!feedback) return null
  const { color } = feedback
  const dimension = feedback.kind === 'gap'
  const [from, to] = dimension ? [feedback.from, feedback.to]
    : feedback.kind === 'interference' ? [feedback.overlaps[0].min, feedback.overlaps[0].max]
      : [feedback.area.min, feedback.area.max]
  const start = worldPoint(from)
  const end = worldPoint(to)
  const outline = feedback.kind === 'contact' || feedback.kind === 'alignment' ? faceOutline(feedback.area) : undefined
  return (
    <>
      {(dimension || outline) && (
        <Line points={outline ?? gapDimension(start, end)} segments={dimension} color={color} lineWidth={2}
          depthTest={false} depthWrite={false} toneMapped={false} renderOrder={11} raycast={() => null} />
      )}
      <Html center position={start.clone().lerp(end, 0.5)} zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
        <div className="snap-feedback-label" style={{ color }}>{feedback.label}</div>
      </Html>
    </>
  )
}
