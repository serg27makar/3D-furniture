import { Edges } from '@react-three/drei'
import type { InterferenceFeedback } from './feedbackModel'
import { toScenePosition } from './units'

export function CollisionHighlight({ collision }: { collision: InterferenceFeedback | undefined }) {
  if (!collision) return null
  const { color } = collision
  return collision.overlaps.map(({ min, max }, index) => {
    const size = { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z }
    const center = { x: min.x + size.x / 2, y: min.y + size.y / 2, z: min.z + size.z / 2 }
    return (
      <mesh key={index} position={toScenePosition(center)} renderOrder={10} raycast={() => null}>
        <boxGeometry args={toScenePosition(size)} />
        <meshBasicMaterial color={color} transparent opacity={0.22} depthTest={false} depthWrite={false} toneMapped={false} />
        <Edges color={color} lineWidth={2} depthTest={false} depthWrite={false} toneMapped={false}
          renderOrder={11} raycast={() => null} />
      </mesh>
    )
  })
}
