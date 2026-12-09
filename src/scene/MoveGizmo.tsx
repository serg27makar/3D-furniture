import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef, type RefObject } from 'react'
import { TransformControls } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { Raycaster, Vector2, type Group } from 'three'
import { useEditorStore } from '../editor/store'
import { nearestRotationEdge } from './rotationEdgePicker'
import { sceneUnitsToMillimeters } from './units'
import { beginMoveDrag, beginRotateDrag, getMoveTarget, getRotationOrigin, isMoveHandle } from './transformAdapter'

interface MoveGizmoProps {
  proxy: Group
  mode: 'move' | 'rotate' | undefined
  orbit: RefObject<{ enabled: boolean } | null>
  edgeAxis?: 'x' | 'y' | 'z'
}

interface OwnedDrag {
  session: ReturnType<typeof beginMoveDrag> | ReturnType<typeof beginRotateDrag>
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

export function MoveGizmo({ proxy, mode, orbit, edgeAxis }: MoveGizmoProps) {
  const canvas = useThree((state) => state.gl.domElement)
  const camera = useThree((state) => state.camera)
  const scene = useThree((state) => state.scene)
  const edgePicker = useRef(new Raycaster())
  const pending = useRef<{ event: PointerEvent; touchAction: string } | null>(null)
  const drag = useRef<OwnedDrag | null>(null)
  const consumeClick = useRef<number | null>(null)
  const disconnectControl = useRef<(() => void) | null>(null)
  const [controlVersion, setControlVersion] = useState(0)

  useLayoutEffect(() => {
    const { ownerDocument } = canvas
    const captureDown = (event: PointerEvent) => {
      if (mode === 'rotate' && event.isPrimary && event.button === primaryButton && !drag.current) {
        const { project, selection, selectedParts, setSelectedRotationEdge } = useEditorStore.getState()
        if (selection?.type === 'part' && selectedParts.length <= 1) {
          const part = selection.unitId === undefined
            ? project.looseParts.find((item) => item.id === selection.partId)
            : project.units.find((unit) => unit.id === selection.unitId)?.parts.find((item) => item.id === selection.partId)
          const root = scene.getObjectByName(`rotation-part-${selection.partId}`)
          if (part && root) {
            const rect = canvas.getBoundingClientRect()
            const pointer = new Vector2(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height)
            edgePicker.current.setFromCamera(pointer, camera)
            for (const hit of edgePicker.current.intersectObject(root, true)) {
              const local = hit.object.parent?.worldToLocal(hit.point.clone())
              if (!local) continue
              const edge = nearestRotationEdge(part, {
                x: sceneUnitsToMillimeters(local.x), y: sceneUnitsToMillimeters(local.y), z: sceneUnitsToMillimeters(local.z),
              })
              if (!edge) continue
              setSelectedRotationEdge(edge)
              consumeClick.current = event.pointerId
              event.preventDefault()
              event.stopImmediatePropagation()
              return
            }
          }
        }
      }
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
  }, [canvas, camera, scene, mode])

  useLayoutEffect(() => {
    if (!mode) return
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
  }, [canvas, mode])

  const start = (handle: unknown) => {
    const pointer = pending.current
    if (!mode || (mode === 'move' ? !isMoveHandle(handle) : edgeAxis ? String(handle) !== edgeAxis.toUpperCase() : !['X', 'Y', 'Z', 'E', 'XYZE'].includes(String(handle)))
      || !pointer || !pointer.event.isPrimary || pointer.event.button !== primaryButton || drag.current) return
    const { project, selection, selectedParts, preview } = useEditorStore.getState()
    const target = getMoveTarget(preview?.project ?? project, selection, selectedParts)
    if (!target) return

    pointer.event.preventDefault()
    const onEnd = (committed: boolean) => {
        const active = drag.current
        drag.current = null
        if (selectedParts.length > 1 && mode === 'rotate') proxy.rotation.set(0, 0, 0)
        if (!active || (committed && active.nativePointerUp)) return
        // Remove the native move listener immediately. Only a primary pointerup resets Drei's drag.
        disconnectControl.current?.()
        restorePointerInput(canvas, active)
        if (!committed) {
          const { project, selection, selectedParts: parts } = useEditorStore.getState()
          const restored = mode === 'rotate' && parts.length <= 1 ? getRotationOrigin(project, selection) : getMoveTarget(project, selection, parts)?.origin
          if (restored) proxy.position.set(restored.x, restored.y, restored.z)
        }
        setControlVersion((version) => version + 1)
    }
    const session = mode === 'rotate' ? beginRotateDrag(orbit.current, onEnd)
      : beginMoveDrag(target, handle as Parameters<typeof beginMoveDrag>[1], orbit.current, { proxyStart: proxy.position.clone(), onEnd })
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
    if (mode === 'rotate') drag.current?.session.preview(proxy.rotation, proxy.quaternion)
    else {
      const position = drag.current?.session.preview(proxy.position)
      if (position) proxy.position.set(position.x, position.y, position.z)
    }
  }

  return mode ? <MoveControls key={`${mode}-${edgeAxis ?? 'center'}-${controlVersion}`} mode={mode} edgeAxis={edgeAxis} canvas={canvas} proxy={proxy} disconnectRef={disconnectControl}
    onStart={start} onPreview={preview} /> : null
}

function MoveControls({ mode, edgeAxis, canvas, proxy, disconnectRef, onStart, onPreview }: {
  mode: 'move' | 'rotate'
  edgeAxis?: 'x' | 'y' | 'z'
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

  return <TransformControls ref={connect} domElement={stagingElement} object={proxy} mode={mode === 'move' ? 'translate' : 'rotate'} space={edgeAxis && mode === 'rotate' ? 'local' : 'world'}
    showX={!edgeAxis || edgeAxis === 'x'} showY={!edgeAxis || edgeAxis === 'y'} showZ={!edgeAxis || edgeAxis === 'z'}
    onMouseDown={() => {
      // three-stdlib exposes its picked axis at runtime, though its declarations mark it private.
      if (controlRef.current) onStart(Reflect.get(controlRef.current, 'axis'))
    }}
    onObjectChange={onPreview} />
}
