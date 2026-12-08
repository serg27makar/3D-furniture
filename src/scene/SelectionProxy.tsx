import { useLayoutEffect, useState, type RefObject } from 'react'
import { Group } from 'three'
import { useThree } from '@react-three/fiber'
import { MoveGizmo } from './MoveGizmo'
import { getSelectedPart, useEditorStore } from '../editor/store'
import type { TransformMode } from '../editor/components/ViewportToolbar'
import type { MoveTarget } from './transformAdapter'

interface SelectionProxyProps {
  target: MoveTarget
  mode: TransformMode
  orbit: RefObject<{ enabled: boolean } | null>
}

export function SelectionProxy({ target, mode, orbit }: SelectionProxyProps) {
  const [proxy] = useState(() => new Group())
  const invalidate = useThree((state) => state.invalidate)
  const part = useEditorStore((state) => getSelectedPart(state.project, state.selection))
  const group = useEditorStore((state) => state.selectedParts.length > 1)
  const rotation = group ? undefined : part?.rotation
  const { x, y, z } = target.origin

  useLayoutEffect(() => {
    proxy.position.set(x, y, z)
    invalidate()
  }, [proxy, x, y, z, invalidate])

  useLayoutEffect(() => {
    proxy.rotation.set((rotation?.x ?? 0) * Math.PI / 180, (rotation?.y ?? 0) * Math.PI / 180, (rotation?.z ?? 0) * Math.PI / 180)
    invalidate()
  }, [proxy, rotation?.x, rotation?.y, rotation?.z, invalidate])

  return (
    <>
      <primitive object={proxy} />
      <MoveGizmo proxy={proxy} mode={mode === 'rotate' && target.selection.type === 'part' ? 'rotate' : mode === 'move' ? 'move' : undefined} orbit={orbit} />
    </>
  )
}
