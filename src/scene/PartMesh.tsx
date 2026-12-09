import type { ThreeEvent } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import { Color } from 'three'
import type { PartV2, RotationEdge } from '../domain/types'
import { getPartOrientation, getPartPivotWorld, getPivotOffset } from '../domain/rotation'
import { millimetersToSceneUnits, sceneUnitsToMillimeters, toScenePosition } from './units'
import { getPartAppearance, getPartRenderLayout } from './partAppearance'
import { RotationEdgeHandles, RotationEdgePreview } from './RotationEdgeHandles'
import { nearestRotationEdge } from './rotationEdgePicker'
import { textureSource } from '../textures/catalog'
import { TextureMaterials } from './TextureMaterials'

interface PartMeshProps {
  part: PartV2
  selected: boolean
  onSelect?: (id: string, toggle: boolean) => void
  onSelectRotationEdge?: (edge: RotationEdge) => void
  previewRotationEdge?: RotationEdge
}

export function PartMesh({ part, selected, onSelect, onSelectRotationEdge, previewRotationEdge }: PartMeshProps) {
  const appearance = getPartAppearance(part, selected)
  const { raw, finished, strips } = getPartRenderLayout(part)
  const hasBanding = strips.length > 0
  const bandColor = hasBanding ? new Color(appearance.materialColor).multiplyScalar(0.78) : undefined
  const materialTexture = part.material.texture
  const imageSource = materialTexture && textureSource(materialTexture)
  const outline = <Edges threshold={15} scale={appearance.edgeScale} color={appearance.edgeColor} lineWidth={appearance.edgeWidth} raycast={() => null} />
  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (onSelectRotationEdge && event.object?.parent && event.point) {
      const point = event.object.parent.worldToLocal(event.point.clone())
      const edge = nearestRotationEdge(part, { x: sceneUnitsToMillimeters(point.x), y: sceneUnitsToMillimeters(point.y), z: sceneUnitsToMillimeters(point.z) })
      if (edge) return onSelectRotationEdge(edge)
    }
    onSelect?.(part.id, event.ctrlKey || event.shiftKey)
  }
  const pivot = getPivotOffset(part)
  const worldPivot = getPartPivotWorld(part)
  return (
    <group name={`rotation-part-${part.id}`} position={toScenePosition(worldPivot)} onClick={onSelect ? handleClick : undefined}>
      <group quaternion={getPartOrientation(part)}>
        <group position={toScenePosition({ x: -pivot.x, y: -pivot.y, z: -pivot.z })}>
      <mesh position={toScenePosition(raw.center)} castShadow receiveShadow>
        <boxGeometry args={raw.size.map(millimetersToSceneUnits) as typeof raw.size} />
        {imageSource && materialTexture
          ? <TextureMaterials source={imageSource} texture={materialTexture} size={raw.size}
              emissive={appearance.emissive} emissiveIntensity={appearance.emissiveIntensity} />
          : <meshStandardMaterial color={appearance.materialColor} emissive={appearance.emissive} emissiveIntensity={appearance.emissiveIntensity} />}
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
      {onSelectRotationEdge && <RotationEdgeHandles part={part} onSelect={onSelectRotationEdge} previewEdge={previewRotationEdge} />}
      {previewRotationEdge && !onSelectRotationEdge && <RotationEdgePreview part={part} edge={previewRotationEdge} />}
        </group>
      </group>
    </group>
  )
}
