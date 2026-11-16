import { Canvas } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { useEditorStore } from '../editor/store'
import { PartMesh } from './PartMesh'

export function EditorCanvas() {
  const parts = useEditorStore((state) => state.project.parts)
  const selected = useEditorStore((state) => state.selectedPartId)
  const selectPart = useEditorStore((state) => state.selectPart)
  return (
    <div className="scene" aria-label="3D-сцена">
      <Canvas camera={{ position: [1.8, 1.4, 2.2], fov: 42 }} shadows onPointerMissed={() => selectPart(null)}>
        <color attach="background" args={['#171b21']} />
        <ambientLight intensity={1.2} />
        <directionalLight position={[3, 5, 4]} intensity={2.2} castShadow />
        {parts.map((part) => <PartMesh key={part.id} part={part} selected={selected === part.id} onSelect={selectPart} />)}
        <Grid infiniteGrid cellSize={0.1} sectionSize={1} fadeDistance={8} cellColor="#39414c" sectionColor="#596575" />
        <OrbitControls makeDefault target={[0, 0.45, 0]} />
      </Canvas>
      <div className="scene-hint">Ліва кнопка — обертання · Колесо — масштаб · Права — панорама</div>
    </div>
  )
}
