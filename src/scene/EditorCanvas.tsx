import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { useEditorStore } from '../editor/store'
import { PartMesh } from './PartMesh'
import { UnitGroup } from './UnitGroup'

export function EditorCanvas() {
  const project = useEditorStore((state) => state.project)
  const selection = useEditorStore((state) => state.selection)
  const selectUnit = useEditorStore((state) => state.selectUnit)
  const selectPart = useEditorStore((state) => state.selectPart)
  const [scope, setScope] = useState<'part' | 'unit'>('part')
  const selectedLoosePartId = selection?.type === 'part' && selection.unitId === undefined ? selection.partId : null
  return (
    <div className="scene" aria-label="3D-сцена">
      <Canvas camera={{ position: [1.8, 1.4, 2.2], fov: 42 }} shadows onPointerMissed={() => selectPart(null)}>
        <color attach="background" args={['#171b21']} />
        <ambientLight intensity={1.2} />
        <directionalLight position={[3, 5, 4]} intensity={2.2} castShadow />
        {project.units.map((unit) => (
          <UnitGroup key={unit.id} unit={unit} selection={selection} selectWholeUnit={scope === 'unit'}
            onSelectUnit={selectUnit} onSelectPart={selectPart} />
        ))}
        {project.looseParts.map((part) => (
          <PartMesh key={part.id} part={part} selected={selectedLoosePartId === part.id} onSelect={selectPart} />
        ))}
        <Grid infiniteGrid cellSize={0.1} sectionSize={1} fadeDistance={8} cellColor="#39414c" sectionColor="#596575" />
        <OrbitControls makeDefault target={[0, 0.45, 0]} />
      </Canvas>
      <div className="scene-selection" role="group" aria-label="Вибір на сцені">
        <button type="button" aria-pressed={scope === 'unit'} onClick={() => setScope('unit')}>Одиниця</button>
        <button type="button" aria-pressed={scope === 'part'} onClick={() => setScope('part')}>Деталь</button>
      </div>
      <div className="scene-hint">Ліва кнопка — обертання · Колесо — масштаб · Права — панорама</div>
    </div>
  )
}
