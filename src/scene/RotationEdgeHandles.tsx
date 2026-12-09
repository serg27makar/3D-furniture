import type { ThreeEvent } from '@react-three/fiber'
import { getFinishedPartBounds } from '../domain/edgeBanding'
import { getPivotOffset, rotationEdges, sameRotationEdge } from '../domain/rotation'
import type { PartV2, RotationEdge } from '../domain/types'
import { millimetersToSceneUnits, toScenePosition } from './units'

export function RotationEdgeHandles({ part, onSelect }: { part: PartV2; onSelect: (edge: RotationEdge) => void }) {
  const bounds = getFinishedPartBounds(part)
  return <group>
    {[...rotationEdges.map((edge) => {
      const point = getPivotOffset({ ...part, rotationEdge: edge })
      const length = bounds.max[edge.axis] - bounds.min[edge.axis]
      const key = `${edge.axis}:${edge.first}:${edge.second}`
      const rotation: [number, number, number] = edge.axis === 'x' ? [0, 0, -Math.PI / 2]
        : edge.axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]
      const click = (event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation()
        onSelect(edge)
      }
      return <mesh key={key} name={`rotation-edge-${key}`} position={toScenePosition(point)} rotation={rotation} onClick={click}>
        <cylinderGeometry args={[0.004, 0.004, millimetersToSceneUnits(length), 8]} />
        <meshBasicMaterial color={sameRotationEdge(part.rotationEdge, edge) ? '#ffd077' : '#77c7e8'}
          transparent opacity={sameRotationEdge(part.rotationEdge, edge) ? 0.95 : 0.52} depthTest={false} />
      </mesh>
    }), ...(part.rotationEdge ? [
      <mesh key="pivot-marker" name="rotation-pivot" position={toScenePosition(getPivotOffset(part))} raycast={() => null}>
        <sphereGeometry args={[0.006, 12, 8]} />
        <meshBasicMaterial color="#ffe3a6" depthTest={false} />
      </mesh>,
    ] : [])]}
  </group>
}
