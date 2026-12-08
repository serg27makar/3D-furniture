import { useLayoutEffect, useState, type RefObject } from 'react'
import { Group } from 'three'
import { useThree } from '@react-three/fiber'
import { MoveGizmo } from './MoveGizmo'
import { getSelectedPart, useEditorStore } from '../editor/store'
import type { TransformMode } from '../editor/components/ViewportToolbar'
import type { MoveTarget } from './transformAdapter'
import { getRotationOrigin } from './transformAdapter'
import { getPartOrientation } from '../domain/rotation'

interface SelectionProxyProps {
  target: MoveTarget
  mode: TransformMode
  orbit: RefObject<{ enabled: boolean } | null>
}

export function SelectionProxy({ target, mode, orbit }: SelectionProxyProps) {
  const [proxy] = useState(() => new Group())
  const invalidate = useThree((state) => state.invalidate)
  const part = useEditorStore((state) => getSelectedPart(state.project, state.selection))
  const project = useEditorStore((state) => state.project)
  const selection = useEditorStore((state) => state.selection)
  const group = useEditorStore((state) => state.selectedParts.length > 1)
  const rotation = group ? undefined : part?.rotation
  const rotateOrigin = mode === 'rotate' && !group ? getRotationOrigin(project, selection) : undefined
  const { x, y, z } = rotateOrigin ?? target.origin

  useLayoutEffect(() => {
    proxy.position.set(x, y, z)
    invalidate()
  }, [proxy, x, y, z, invalidate])

  useLayoutEffect(() => {
    if (part && !group) proxy.quaternion.copy(getPartOrientation(part))
    else proxy.rotation.set((rotation?.x ?? 0) * Math.PI / 180, (rotation?.y ?? 0) * Math.PI / 180, (rotation?.z ?? 0) * Math.PI / 180)
    invalidate()
  }, [proxy, part, group, rotation?.x, rotation?.y, rotation?.z, invalidate])

  return (
    <>
      <primitive object={proxy} />
      <MoveGizmo proxy={proxy} mode={mode === 'rotate' && target.selection.type === 'part' ? 'rotate' : mode === 'move' ? 'move' : undefined} orbit={orbit} edgeAxis={mode === 'rotate' && !group ? part?.rotationEdge?.axis : undefined} />
    </>
  )
}
