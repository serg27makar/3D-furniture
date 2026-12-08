import { Edges } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import type { FurnitureUnit, Selection } from '../domain/types'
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
}

export function UnitGroup({ unit, selection, selectedParts, selectWholeUnit, onSelectUnit, onSelectPart }: UnitGroupProps) {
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
          onSelect={selectWholeUnit ? undefined : selectPart} />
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
