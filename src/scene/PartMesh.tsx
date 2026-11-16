import type { ThreeEvent } from '@react-three/fiber'
import type { Part } from '../domain/types'
import { millimetersToSceneUnits } from './units'

interface PartMeshProps {
  part: Part
  selected: boolean
  onSelect: (id: string) => void
}

export function PartMesh({ part, selected, onSelect }: PartMeshProps) {
  const { width, height, depth } = part.dimensions
  const { x, y, z } = part.position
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
      <meshStandardMaterial color={selected ? '#f2aa4c' : part.material.color} emissive={selected ? '#4b2e08' : '#000000'} />
    </mesh>
  )
}
