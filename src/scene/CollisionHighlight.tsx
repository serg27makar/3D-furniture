import { Edges } from '@react-three/drei'
import { useEffect, useMemo } from 'react'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { useEditorStore } from '../editor/store'
import { intersectionVertices, type InterferenceFeedback } from './feedbackModel'
import { millimetersToSceneUnits, toScenePosition } from './units'

function RotatedOverlap({ vertices, color }: { vertices: NonNullable<ReturnType<typeof intersectionVertices>>; color: string }) {
  const geometry = useMemo(() => new ConvexGeometry(vertices.map((point) => point.clone().multiplyScalar(millimetersToSceneUnits(1)))), [vertices])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} renderOrder={10} raycast={() => null}>
      <meshBasicMaterial color={color} transparent opacity={0.22} depthTest={false} depthWrite={false} toneMapped={false} />
      <Edges color={color} lineWidth={2} depthTest={false} depthWrite={false} toneMapped={false}
        renderOrder={11} raycast={() => null} />
    </mesh>
  )
}

export function CollisionHighlight({ collision }: { collision: InterferenceFeedback | undefined }) {
  const project = useEditorStore((state) => state.project)
  const shapes = useMemo(() => collision?.pairs.map((pair) => intersectionVertices(project, pair)), [collision, project])
  if (!collision) return null
  const { color } = collision
  return collision.overlaps.map(({ min, max }, index) => {
    const vertices = shapes?.[index]
    if (vertices) return vertices.length ? <RotatedOverlap key={index} vertices={vertices} color={color} /> : null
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
