import { Edges } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import type { FurnitureUnit, RotationEdge, Selection } from '../domain/types'
import type { PartSelection } from '../domain/transforms'
import { PartMesh } from './PartMesh'
import { getUnitBounds, toScenePosition } from './units'

interface UnitGroupProps {
  unit: FurnitureUnit
  selection: Selection
  selectedParts: readonly PartSelection[]
  selectWholeUnit: boolean
  onSelectUnit: (id: string) => void
  onSelectPart: (partId: string, unitId: string, toggle: boolean) => void
  rotationPartId?: string
  onSelectRotationEdge?: (edge: RotationEdge) => void
  previewRotationEdge?: RotationEdge
}

export function UnitGroup({ unit, selection, selectedParts, selectWholeUnit, onSelectUnit, onSelectPart, rotationPartId, onSelectRotationEdge, previewRotationEdge }: UnitGroupProps) {
  const unitSelection = selection?.unitId === unit.id ? selection : null
  const bounds = unitSelection?.type === 'unit' ? getUnitBounds(unit.parts) : undefined
  const selectUnit = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onSelectUnit(unit.id)
  }
  const selectPart = (partId: string, toggle: boolean) => onSelectPart(partId, unit.id, toggle)

  return (
    <group position={toScenePosition(unit.position)} onClick={selectWholeUnit ? selectUnit : undefined}>
      {unit.parts.map((part) => (
        <PartMesh key={part.id} part={part} selected={selectedParts.some((selected) => selected.unitId === unit.id && selected.partId === part.id)}
          onSelect={selectWholeUnit ? undefined : selectPart}
          onSelectRotationEdge={part.id === rotationPartId ? onSelectRotationEdge : undefined}
          previewRotationEdge={selection?.type === 'part' && selection.partId === part.id ? previewRotationEdge : undefined} />
      ))}
      {bounds && (
        <mesh position={bounds.center} raycast={() => null}>
          <boxGeometry args={bounds.size} />
          <meshBasicMaterial visible={false} />
          <Edges scale={1.004} color="#efa64b" lineWidth={1.8} />
        </mesh>
      )}
    </group>
  )
}
