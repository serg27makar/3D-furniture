import type { ThreeEvent } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import type { Part } from '../domain/types'
import { millimetersToSceneUnits } from './units'
import { getPartAppearance } from './partAppearance'

interface PartMeshProps {
  part: Part
  selected: boolean
  onSelect: (id: string) => void
}

export function PartMesh({ part, selected, onSelect }: PartMeshProps) {
  const { width, height, depth } = part.dimensions
  const { x, y, z } = part.position
  const appearance = getPartAppearance(part, selected)
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onSelect(part.id)
  }
  return (
    <mesh
      position={[millimetersToSceneUnits(x), millimetersToSceneUnits(y), millimetersToSceneUnits(z)]}
      onClick={handleClick}
      castShadow
      receiveShadow
    >
      <boxGeometry args={[millimetersToSceneUnits(width), millimetersToSceneUnits(height), millimetersToSceneUnits(depth)]} />
      <meshStandardMaterial color={appearance.materialColor} emissive={appearance.emissive} emissiveIntensity={appearance.emissiveIntensity} />
      <Edges threshold={15} scale={appearance.edgeScale} color={appearance.edgeColor} lineWidth={appearance.edgeWidth} raycast={() => null} />
    </mesh>
  )
}
