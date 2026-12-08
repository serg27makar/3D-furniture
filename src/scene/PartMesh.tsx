import type { ThreeEvent } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import { Color } from 'three'
import type { PartV2 } from '../domain/types'
import { millimetersToSceneUnits, toScenePosition } from './units'
import { getPartAppearance, getPartRenderLayout } from './partAppearance'

interface PartMeshProps {
  part: PartV2
  selected: boolean
  onSelect?: (id: string, toggle: boolean) => void
}

export function PartMesh({ part, selected, onSelect }: PartMeshProps) {
  const appearance = getPartAppearance(part, selected)
  const { raw, finished, strips } = getPartRenderLayout(part)
  const hasBanding = strips.length > 0
  const bandColor = hasBanding ? new Color(appearance.materialColor).multiplyScalar(0.78) : undefined
  const outline = <Edges threshold={15} scale={appearance.edgeScale} color={appearance.edgeColor} lineWidth={appearance.edgeWidth} raycast={() => null} />
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onSelect?.(part.id, event.ctrlKey || event.shiftKey)
  }
  const rotation = part.rotation ?? { x: 0, y: 0, z: 0 }
  return (
    <group position={toScenePosition(part.localPosition)} rotation={['x', 'y', 'z'].map((axis) =>
      (rotation[axis as keyof typeof rotation] % 360) * Math.PI / 180) as [number, number, number]} onClick={onSelect ? handleClick : undefined}>
      <mesh position={toScenePosition(raw.center)} castShadow receiveShadow>
        <boxGeometry args={raw.size.map(millimetersToSceneUnits) as typeof raw.size} />
        <meshStandardMaterial color={appearance.materialColor} emissive={appearance.emissive} emissiveIntensity={appearance.emissiveIntensity} />
        {!hasBanding && outline}
      </mesh>
      {strips.map(({ side, center, size }) => (
        <mesh key={side} position={toScenePosition(center)} castShadow receiveShadow>
          <boxGeometry args={size.map(millimetersToSceneUnits) as typeof size} />
          <meshStandardMaterial color={bandColor} emissive={appearance.emissive} emissiveIntensity={appearance.emissiveIntensity} />
        </mesh>
      ))}
      {hasBanding && (
        <mesh position={toScenePosition(finished.center)} raycast={() => null}>
          <boxGeometry args={finished.size.map(millimetersToSceneUnits) as typeof finished.size} />
          <meshBasicMaterial visible={false} />
          {outline}
        </mesh>
      )}
    </group>
  )
}
