import { useMemo, useRef, useState, type ComponentRef } from 'react'
import { Canvas } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { CollisionNotice } from '../editor/components/CollisionNotice'
import { ViewportToolbar, type TransformMode } from '../editor/components/ViewportToolbar'
import { useEditorStore } from '../editor/store'
import { analyzePlacement } from '../geometry/relations'
import { FACE_SNAP_TOLERANCE } from '../geometry/snapping'
import { CollisionHighlight } from './CollisionHighlight'
import { getFeedbackModel } from './feedbackModel'
import { PartMesh } from './PartMesh'
import { ResizeCage } from './ResizeCage'
import { SelectionProxy } from './SelectionProxy'
import { SnapFeedback } from './SnapFeedback'
import { getResizeCage } from './resizeAdapter'
import { getMoveTarget } from './transformAdapter'
import { UnitGroup } from './UnitGroup'
import { useCommittedCollision } from './useCommittedCollision'

const camera = { position: [1.8, 1.4, 2.2] as [number, number, number], fov: 42 }
const orbitTarget: [number, number, number] = [0, 0.45, 0]

export function EditorCanvas() {
  const project = useEditorStore((state) => state.project)
  const selection = useEditorStore((state) => state.selection)
  const selectUnit = useEditorStore((state) => state.selectUnit)
  const selectPart = useEditorStore((state) => state.selectPart)
  const preview = useEditorStore((state) => state.preview?.pointerTransform ? state.preview : null)
  const committedCollision = useCommittedCollision()
  const [scope, setScope] = useState<'part' | 'unit'>('part')
  const [mode, setMode] = useState<TransformMode>('move')
  const orbit = useRef<ComponentRef<typeof OrbitControls>>(null)
  const moveTarget = getMoveTarget(project, selection)
  const resizeTarget = mode === 'resize' ? getResizeCage(project, selection) : undefined
  const selectedLoosePartId = selection?.type === 'part' && selection.unitId === undefined ? selection.partId : null
  const baseline = preview?.project
  const templateJoints = useMemo(() => baseline && selection?.type === 'part' && selection.unitId !== undefined
    ? analyzePlacement(baseline, selection, { maxGap: FACE_SNAP_TOLERANCE }) : undefined, [baseline, selection])
  const feedback = useMemo(() => preview && (preview.project !== project || preview.snap)
    ? getFeedbackModel(analyzePlacement(project, selection, { maxGap: FACE_SNAP_TOLERANCE }), preview.snap, templateJoints)
    : undefined, [preview, project, selection, templateJoints])
  const collision = preview ? (feedback?.kind === 'interference' ? feedback : undefined) : committedCollision
  return (
    <div className="scene" aria-label="3D-сцена">
      <Canvas camera={camera} shadows onPointerMissed={() => selectPart(null)}>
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
        <OrbitControls ref={orbit} target={orbitTarget} />
        {moveTarget && <SelectionProxy target={moveTarget} moveEnabled={mode === 'move'} orbit={orbit} />}
        <ResizeCage target={resizeTarget} orbit={orbit} />
        <SnapFeedback feedback={feedback} />
        <CollisionHighlight collision={collision} />
      </Canvas>
      <ViewportToolbar mode={mode} onModeChange={setMode} scope={scope} onScopeChange={setScope} />
      <CollisionNotice collision={preview ? undefined : committedCollision} />
      <div className="scene-hint">Ліва кнопка — обертання · Колесо — масштаб · Права — панорама</div>
    </div>
  )
}
