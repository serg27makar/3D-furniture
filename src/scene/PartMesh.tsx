import type { ThreeEvent } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import type { PartV2 } from '../domain/types'
import { millimetersToSceneUnits, toScenePosition } from './units'
import { getPartAppearance } from './partAppearance'

interface PartMeshProps {
  part: PartV2
  selected: boolean
  onSelect?: (id: string) => void
}

export function PartMesh({ part, selected, onSelect }: PartMeshProps) {
  const { width, height, depth } = part.dimensions
  const appearance = getPartAppearance(part, selected)
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onSelect?.(part.id)
  }
  return (
    <mesh
      position={toScenePosition(part.localPosition)}
      onClick={onSelect ? handleClick : undefined}
      castShadow
      receiveShadow
    >
      <boxGeometry args={[millimetersToSceneUnits(width), millimetersToSceneUnits(height), millimetersToSceneUnits(depth)]} />
      <meshStandardMaterial color={appearance.materialColor} emissive={appearance.emissive} emissiveIntensity={appearance.emissiveIntensity} />
      <Edges threshold={15} scale={appearance.edgeScale} color={appearance.edgeColor} lineWidth={appearance.edgeWidth} raycast={() => null} />
    </mesh>
  )
}
