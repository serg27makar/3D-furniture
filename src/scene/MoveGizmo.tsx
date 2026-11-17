import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { TransformControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import type { Group } from 'three'
import { useEditorStore } from '../editor/store'
import { beginMoveDrag, getMoveTarget } from './transformAdapter'

interface MoveGizmoProps {
  proxy: Group
  enabled: boolean
  orbit: RefObject<{ enabled: boolean } | null>
}

interface OwnedDrag {
  session: ReturnType<typeof beginMoveDrag>
  pointerId: number
  touchAction: string
}

export function MoveGizmo({ proxy, enabled, orbit }: MoveGizmoProps) {
  const canvas = useThree((state) => state.gl.domElement)
  const pending = useRef<{ event: PointerEvent; touchAction: string } | null>(null)
  const drag = useRef<OwnedDrag | null>(null)
  const consumeClick = useRef<number | null>(null)
  const [controlVersion, setControlVersion] = useState(0)

  useLayoutEffect(() => {
    const { ownerDocument } = canvas
    const captureDown = (event: PointerEvent) => {
      if (drag.current) {
        event.stopImmediatePropagation()
        return
      }
      consumeClick.current = null
      pending.current = { event, touchAction: canvas.style.touchAction }
    }
    const routePointer = (event: PointerEvent) => {
      const active = drag.current
      if (!active) return
      if (active.pointerId !== event.pointerId) event.stopPropagation()
      else if (event.type === 'pointerup' && event.button === 0) active.session.commit()
      else if (event.type === 'pointercancel') active.session.cancel()
    }
    const captureClick = (event: MouseEvent) => {
      if (consumeClick.current === null || event.detail === 0) return
      if (event instanceof PointerEvent && event.pointerId !== consumeClick.current) return
      consumeClick.current = null
      event.stopPropagation()
    }
    const cancel = () => drag.current?.session.cancel()
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current) return
      event.preventDefault()
      cancel()
    }

    canvas.addEventListener('pointerdown', captureDown, true)
    canvas.addEventListener('click', captureClick, true)
    ownerDocument.addEventListener('pointermove', routePointer, true)
    ownerDocument.addEventListener('pointerup', routePointer, true)
    ownerDocument.addEventListener('pointercancel', routePointer, true)
    ownerDocument.defaultView?.addEventListener('keydown', escape)
    ownerDocument.defaultView?.addEventListener('blur', cancel)
    return () => {
      canvas.removeEventListener('pointerdown', captureDown, true)
      canvas.removeEventListener('click', captureClick, true)
      ownerDocument.removeEventListener('pointermove', routePointer, true)
      ownerDocument.removeEventListener('pointerup', routePointer, true)
      ownerDocument.removeEventListener('pointercancel', routePointer, true)
      ownerDocument.defaultView?.removeEventListener('keydown', escape)
      ownerDocument.defaultView?.removeEventListener('blur', cancel)
    }
  }, [canvas])

  useLayoutEffect(() => {
    if (!enabled) return
    return () => {
      const active = drag.current
      drag.current = null
      if (active) {
        try {
          active.session.cancel()
        } finally {
          canvas.style.touchAction = active.touchAction
        }
      }
    }
  }, [canvas, enabled])

  const start = () => {
    const pointer = pending.current
    if (!pointer || !pointer.event.isPrimary || drag.current) return
    const { project, selection, preview } = useEditorStore.getState()
    const target = getMoveTarget(preview?.project ?? project, selection)
    if (!target) return

    // TransformControls constrains the raw position to the picked axis or plane.
    const session = beginMoveDrag(target, 'XYZ', orbit.current, {
      proxyStart: proxy.position.clone(),
      onEnd: (committed) => {
        const active = drag.current
        drag.current = null
        if (!active || committed) return
        canvas.style.touchAction = active.touchAction
        const { project, selection } = useEditorStore.getState()
        const restored = getMoveTarget(project, selection)?.origin
        if (restored) proxy.position.set(restored.x, restored.y, restored.z)
        // Recreate the control to release its internal pointer gesture after cancellation.
        setControlVersion((version) => version + 1)
      },
    })
    drag.current = { session, pointerId: pointer.event.pointerId, touchAction: pointer.touchAction }
    consumeClick.current = pointer.event.pointerId
    // The drag belongs to the handle, so scene selection and orbit must not receive this down event.
    pointer.event.stopPropagation()
  }

  const preview = () => {
    const position = drag.current?.session.preview(proxy.position)
    if (position) proxy.position.set(position.x, position.y, position.z)
  }

  return enabled ? <MoveControls key={controlVersion} canvas={canvas} proxy={proxy} onStart={start} onPreview={preview} /> : null
}

function MoveControls({ canvas, proxy, onStart, onPreview }: {
  canvas: HTMLCanvasElement
  proxy: Group
  onStart: () => void
  onPreview: () => void
}) {
  // Drei connects its control during render. Use an isolated document so a discarded StrictMode render
  // cannot add native listeners to the live viewport or its document.
  const [stagingElement] = useState(() => canvas.ownerDocument.implementation.createHTMLDocument().createElement('div'))
  const connect = useCallback((control: ComponentRef<typeof TransformControls> | null) => {
    if (!control) return
    control.connect(canvas)
    return () => control.dispose()
  }, [canvas])

  return <TransformControls ref={connect} domElement={stagingElement} object={proxy} mode="translate" space="world"
    onMouseDown={onStart} onObjectChange={onPreview} />
}
