import type { ThreeEvent } from '@react-three/fiber'
import { getFinishedPartBounds } from '../domain/edgeBanding'
import { getPivotOffset, rotationEdges, sameRotationEdge } from '../domain/rotation'
import type { PartV2, RotationEdge } from '../domain/types'
import { millimetersToSceneUnits, toScenePosition } from './units'

const edgeRotation = (axis: RotationEdge['axis']): [number, number, number] => axis === 'x' ? [0, 0, -Math.PI / 2]
  : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]

export function RotationEdgePreview({ part, edge }: { part: PartV2; edge: RotationEdge }) {
  const point = getPivotOffset({ ...part, rotationEdge: edge })
  const bounds = getFinishedPartBounds(part)
  const length = bounds.max[edge.axis] - bounds.min[edge.axis]
  return <group>
    <mesh name="rotation-edge-preview" position={toScenePosition(point)} rotation={edgeRotation(edge.axis)} raycast={() => null}>
      <cylinderGeometry args={[0.008, 0.008, millimetersToSceneUnits(length), 8]} />
      <meshBasicMaterial color="#ffe08a" depthTest={false} />
    </mesh>
    <mesh name="rotation-edge-preview-pivot" position={toScenePosition(point)} raycast={() => null}>
      <sphereGeometry args={[0.013, 12, 8]} />
      <meshBasicMaterial color="#fff1c9" depthTest={false} />
    </mesh>
  </group>
}

export function RotationEdgeHandles({ part, onSelect, previewEdge }: { part: PartV2; onSelect: (edge: RotationEdge) => void; previewEdge?: RotationEdge }) {
  const bounds = getFinishedPartBounds(part)
  const markerEdge = previewEdge ?? part.rotationEdge
  return <group>
    {[...rotationEdges.map((edge) => {
      const point = getPivotOffset({ ...part, rotationEdge: edge })
      const length = bounds.max[edge.axis] - bounds.min[edge.axis]
      const key = `${edge.axis}:${edge.first}:${edge.second}`
      const rotation = edgeRotation(edge.axis)
      const hovered = sameRotationEdge(previewEdge, edge)
      const selected = !previewEdge && sameRotationEdge(part.rotationEdge, edge)
      const click = (event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation()
        onSelect(edge)
      }
      return <mesh key={key} name={`rotation-edge-${key}`} position={toScenePosition(point)} rotation={rotation} onClick={click}>
        <cylinderGeometry args={[hovered ? 0.008 : 0.004, hovered ? 0.008 : 0.004, millimetersToSceneUnits(length), 8]} />
        <meshBasicMaterial color={hovered ? '#ffe08a' : selected ? '#ffd077' : '#77c7e8'}
          transparent opacity={hovered || selected ? 0.95 : 0.52} depthTest={false} />
      </mesh>
    }), ...(markerEdge ? [
      <mesh key="pivot-marker" name="rotation-pivot" position={toScenePosition(getPivotOffset({ ...part, rotationEdge: markerEdge }))} raycast={() => null}>
        <sphereGeometry args={[previewEdge ? 0.013 : 0.006, 12, 8]} />
        <meshBasicMaterial color={previewEdge ? '#fff1c9' : '#ffe3a6'} depthTest={false} />
      </mesh>,
    ] : [])]}
  </group>
}
