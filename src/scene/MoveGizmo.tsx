import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { TransformControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import type { Group } from 'three'
import { useEditorStore } from '../editor/store'
import { beginMoveDrag, getMoveTarget, isMoveHandle } from './transformAdapter'

interface MoveGizmoProps {
  proxy: Group
  enabled: boolean
  orbit: RefObject<{ enabled: boolean } | null>
}

interface OwnedDrag {
  session: ReturnType<typeof beginMoveDrag>
  pointerId: number
  touchAction: string
  nativePointerUp: boolean
}

const primaryButton = 0
const primaryButtonMask = 1

function restorePointerInput(canvas: HTMLCanvasElement, { pointerId, touchAction }: OwnedDrag) {
  if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
  canvas.style.touchAction = touchAction
}

export function MoveGizmo({ proxy, enabled, orbit }: MoveGizmoProps) {
  const canvas = useThree((state) => state.gl.domElement)
  const pending = useRef<{ event: PointerEvent; touchAction: string } | null>(null)
  const drag = useRef<OwnedDrag | null>(null)
  const consumeClick = useRef<number | null>(null)
  const disconnectControl = useRef<(() => void) | null>(null)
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
      if (active.pointerId !== event.pointerId) {
        if (event.type === 'pointermove' || event.type === 'pointerup') event.stopPropagation()
        return
      }
      if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
        active.session.cancel()
        return
      }
      // A chord can report the primary release as pointermove while another button stays down.
      if (event.buttons & primaryButtonMask) return
      active.nativePointerUp = event.type === 'pointerup' && event.button === primaryButton
      if (!active.nativePointerUp) event.stopPropagation()
      active.session.commit()
    }
    const captureClick = (event: MouseEvent) => {
      if (consumeClick.current === null || event.detail === 0) return
      if (event instanceof PointerEvent && event.pointerId !== consumeClick.current) return
      consumeClick.current = null
      event.stopPropagation()
    }
    const captureContextMenu = (event: MouseEvent) => {
      if (!drag.current && !(event instanceof PointerEvent && event.pointerId === consumeClick.current)) return
      event.preventDefault()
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
    canvas.addEventListener('contextmenu', captureContextMenu, true)
    canvas.addEventListener('lostpointercapture', routePointer)
    ownerDocument.addEventListener('pointermove', routePointer, true)
    ownerDocument.addEventListener('pointerup', routePointer, true)
    ownerDocument.addEventListener('pointercancel', routePointer, true)
    ownerDocument.defaultView?.addEventListener('keydown', escape)
    ownerDocument.defaultView?.addEventListener('blur', cancel)
    return () => {
      canvas.removeEventListener('pointerdown', captureDown, true)
      canvas.removeEventListener('click', captureClick, true)
      canvas.removeEventListener('contextmenu', captureContextMenu, true)
      canvas.removeEventListener('lostpointercapture', routePointer)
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
          restorePointerInput(canvas, active)
        }
      }
    }
  }, [canvas, enabled])

  const start = (handle: unknown) => {
    const pointer = pending.current
    if (!isMoveHandle(handle) || !pointer || !pointer.event.isPrimary || pointer.event.button !== primaryButton || drag.current) return
    const { project, selection, preview } = useEditorStore.getState()
    const target = getMoveTarget(preview?.project ?? project, selection)
    if (!target) return

    pointer.event.preventDefault()
    const session = beginMoveDrag(target, handle, orbit.current, {
      proxyStart: proxy.position.clone(),
      onEnd: (committed) => {
        const active = drag.current
        drag.current = null
        if (!active || (committed && active.nativePointerUp)) return
        // Remove the native move listener immediately. Only a primary pointerup resets Drei's drag.
        disconnectControl.current?.()
        restorePointerInput(canvas, active)
        if (!committed) {
          const { project, selection } = useEditorStore.getState()
          const restored = getMoveTarget(project, selection)?.origin
          if (restored) proxy.position.set(restored.x, restored.y, restored.z)
        }
        setControlVersion((version) => version + 1)
      },
    })
    drag.current = { session, pointerId: pointer.event.pointerId, touchAction: pointer.touchAction, nativePointerUp: false }
    consumeClick.current = pointer.event.pointerId
    // The drag belongs to the handle, so scene selection and orbit must not receive this down event.
    pointer.event.stopPropagation()
    try {
      canvas.setPointerCapture(pointer.event.pointerId)
    } catch {
      session.cancel()
    }
  }

  const preview = () => {
    const position = drag.current?.session.preview(proxy.position)
    if (position) proxy.position.set(position.x, position.y, position.z)
  }

  return enabled ? <MoveControls key={controlVersion} canvas={canvas} proxy={proxy} disconnectRef={disconnectControl}
    onStart={start} onPreview={preview} /> : null
}

function MoveControls({ canvas, proxy, disconnectRef, onStart, onPreview }: {
  canvas: HTMLCanvasElement
  proxy: Group
  disconnectRef: RefObject<(() => void) | null>
  onStart: (handle: unknown) => void
  onPreview: () => void
}) {
  // Drei connects its control during render. Use an isolated document so a discarded StrictMode render
  // cannot add native listeners to the live viewport or its document.
  const [stagingElement] = useState(() => canvas.ownerDocument.implementation.createHTMLDocument().createElement('div'))
  const controlRef = useRef<ComponentRef<typeof TransformControls> | null>(null)
  const connect = useCallback((control: ComponentRef<typeof TransformControls> | null) => {
    controlRef.current = control
    if (!control) return
    control.connect(canvas)
    const dispose = () => {
      if (disconnectRef.current !== dispose) return
      controlRef.current = null
      disconnectRef.current = null
      control.dispose()
    }
    disconnectRef.current = dispose
    return dispose
  }, [canvas, disconnectRef])

  return <TransformControls ref={connect} domElement={stagingElement} object={proxy} mode="translate" space="world"
    onMouseDown={() => {
      // three-stdlib exposes its picked axis at runtime, though its declarations mark it private.
      if (controlRef.current) onStart(Reflect.get(controlRef.current, 'axis'))
    }}
    onObjectChange={onPreview} />
}
