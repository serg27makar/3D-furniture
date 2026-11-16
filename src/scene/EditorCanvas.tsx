import { Canvas } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { useEditorStore } from '../editor/store'
import { PartMesh } from './PartMesh'

export function EditorCanvas() {
  const project = useEditorStore((state) => state.project)
  const selection = useEditorStore((state) => state.selection)
  const selectPart = useEditorStore((state) => state.selectPart)
  const selectedPartId = selection?.type === 'part' ? selection.partId : null
  return (
    <div className="scene" aria-label="3D-сцена">
      <Canvas camera={{ position: [1.8, 1.4, 2.2], fov: 42 }} shadows onPointerMissed={() => selectPart(null)}>
        <color attach="background" args={['#171b21']} />
        <ambientLight intensity={1.2} />
        <directionalLight position={[3, 5, 4]} intensity={2.2} castShadow />
        {project.units.flatMap((unit) => unit.parts.map((part) => {
          const position = {
            x: unit.position.x + part.localPosition.x,
            y: unit.position.y + part.localPosition.y,
            z: unit.position.z + part.localPosition.z,
          }
          return <PartMesh key={part.id} part={{ ...part, position }} selected={selectedPartId === part.id} onSelect={(id) => selectPart(id, unit.id)} />
        }))}
        {project.looseParts.map((part) => (
          <PartMesh key={part.id} part={{ ...part, position: part.localPosition }} selected={selectedPartId === part.id} onSelect={(id) => selectPart(id)} />
        ))}
        <Grid infiniteGrid cellSize={0.1} sectionSize={1} fadeDistance={8} cellColor="#39414c" sectionColor="#596575" />
        <OrbitControls makeDefault target={[0, 0.45, 0]} />
      </Canvas>
      <div className="scene-hint">Ліва кнопка — обертання · Колесо — масштаб · Права — панорама</div>
    </div>
  )
}
