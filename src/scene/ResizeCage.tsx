import { Edges } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { Plane, Raycaster, Vector2, Vector3, type Camera } from 'three'
import type { Axis } from '../domain/types'
import { useEditorStore } from '../editor/store'
import { ResizeHandle } from './ResizeHandle'
import { beginResizeDrag, getResizeCage, type ResizeFace, type ResizeTarget } from './resizeAdapter'

const primaryButtonMask = 1

interface ResizeGesture {
  pointerId: number
  session: NonNullable<ReturnType<typeof beginResizeDrag>>
  displacement: (event: PointerEvent) => number | undefined
}

function measureDrag(canvas: HTMLCanvasElement, camera: Camera, axis: Axis, grip: ResizeFace['position'], down: PointerEvent) {
  const raycaster = new Raycaster()
  const pointer = new Vector2()
  const rayFor = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect()
    pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height)
    raycaster.setFromCamera(pointer, camera)
    return raycaster.ray
  }
  const ray = rayFor(down)
  // The drag plane contains the face axis and is as perpendicular to the starting ray as possible.
  const normal = ray.direction.clone()
  normal[axis] = 0
  if (normal.lengthSq() < 1e-6) return
  const plane = new Plane().setFromNormalAndCoplanarPoint(normal.normalize(), new Vector3(...grip))
  const hit = new Vector3()
  if (!ray.intersectPlane(plane, hit)) return
  const start = hit[axis]
  return (event: PointerEvent) => {
    const nextRay = rayFor(event)
    if (Math.abs(plane.normal.dot(nextRay.direction)) < 1e-6 || !nextRay.intersectPlane(plane, hit)) return
    return hit[axis] - start
  }
}

export function ResizeCage({ target, orbit }: {
  target: ResizeTarget | undefined
  orbit: RefObject<{ enabled: boolean } | null>
}) {
  const canvas = useThree((state) => state.gl.domElement)
  const surface = useThree((state) => state.events.connected) ?? canvas.parentElement ?? canvas
  const camera = useThree((state) => state.camera)
  const drag = useRef<ResizeGesture | null>(null)
  const consumeClick = useRef<number | null>(null)
  const selection = target?.selection
  const selectionKey = selection?.type === 'part' ? selection.partId : selection?.unitId

  // Keep the click guard mounted when switching modes during a pointer gesture.
  useLayoutEffect(() => {
    const { ownerDocument } = canvas
    const captureDown = (event: PointerEvent) => {
      if (drag.current) event.stopImmediatePropagation()
      else if (event.isPrimary && event.button === 0) consumeClick.current = null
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
      event.stopPropagation()
      if (!(event.buttons & primaryButtonMask)) {
        active.session.commit()
        return
      }
      const delta = active.displacement(event)
      if (delta !== undefined) active.session.preview(delta)
    }
    const captureClick = (event: MouseEvent) => {
      if (consumeClick.current === null || event.detail === 0) return
      if (event instanceof PointerEvent && event.pointerId !== consumeClick.current) return
      consumeClick.current = null
      event.stopPropagation()
    }
    const captureContextMenu = (event: MouseEvent) => {
      if (drag.current || (event instanceof PointerEvent && event.pointerId === consumeClick.current)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const cancel = () => drag.current?.session.cancel()
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current) return
      event.preventDefault()
      cancel()
    }

    surface.addEventListener('pointerdown', captureDown, true)
    surface.addEventListener('click', captureClick, true)
    surface.addEventListener('contextmenu', captureContextMenu, true)
    canvas.addEventListener('lostpointercapture', routePointer)
    ownerDocument.addEventListener('pointermove', routePointer, true)
    ownerDocument.addEventListener('pointerup', routePointer, true)
    ownerDocument.addEventListener('pointercancel', routePointer, true)
    ownerDocument.defaultView?.addEventListener('keydown', escape)
    ownerDocument.defaultView?.addEventListener('blur', cancel)
    return () => {
      cancel()
      surface.removeEventListener('pointerdown', captureDown, true)
      surface.removeEventListener('click', captureClick, true)
      surface.removeEventListener('contextmenu', captureContextMenu, true)
      canvas.removeEventListener('lostpointercapture', routePointer)
      ownerDocument.removeEventListener('pointermove', routePointer, true)
      ownerDocument.removeEventListener('pointerup', routePointer, true)
      ownerDocument.removeEventListener('pointercancel', routePointer, true)
      ownerDocument.defaultView?.removeEventListener('keydown', escape)
      ownerDocument.defaultView?.removeEventListener('blur', cancel)
    }
  }, [canvas, surface])

  useLayoutEffect(() => () => drag.current?.session.cancel(), [selectionKey])

  const start = (event: PointerEvent, face: ResizeFace, grip: ResizeFace['position']) => {
    if (drag.current || !event.isPrimary || event.button !== 0) return
    consumeClick.current = event.pointerId
    if (face.disabled) return
    const { project, selection, preview } = useEditorStore.getState()
    const committedTarget = getResizeCage(preview?.project ?? project, selection)
    if (!committedTarget) return
    const displacement = measureDrag(canvas, camera, face.axis, grip, event)
    if (!displacement) return

    const { pointerId } = event
    const session = beginResizeDrag(committedTarget, face, orbit.current, () => {
      drag.current = null
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    })
    if (!session) return
    drag.current = { session, pointerId, displacement }
    try {
      canvas.setPointerCapture(pointerId)
    } catch {
      session.cancel()
    }
  }

  if (!target) return null
  return (
    <>
      <mesh position={target.center} raycast={() => null}>
        <boxGeometry args={target.size} />
        <meshBasicMaterial visible={false} />
        <Edges color="#f4c077" lineWidth={1.5} depthTest={false} renderOrder={2} raycast={() => null} />
      </mesh>
      {target.handles.map((face) => <ResizeHandle key={`${face.axis}-${face.side}`} face={face} onStart={start} />)}
    </>
  )
}
