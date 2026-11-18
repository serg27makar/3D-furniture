import { Html } from '@react-three/drei'
import type { ResizeFace } from './resizeAdapter'

type HandlePosition = ResizeFace['position']

export function ResizeHandle({ face, onStart }: {
  face: ResizeFace
  onStart: (event: PointerEvent, face: ResizeFace, grip: HandlePosition) => void
}) {
  const positive = face.side === 'max'
  const label = `Грань ${positive ? '+' : '−'}${face.axis.toUpperCase()}`
  // Offset grips so the two faces of a thin panel remain distinguishable.
  const grip: HandlePosition = [...face.position]
  const index = { x: 0, y: 1, z: 2 }[face.axis]
  grip[index] += positive ? 0.04 : -0.04

  return (
    <Html center position={grip} zIndexRange={[1, 0]}>
      <button type="button" tabIndex={-1} className="resize-handle"
        aria-label={label} aria-disabled={face.disabled} aria-description={face.tooltip} title={face.tooltip ?? label}
        onPointerDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onStart(event.nativeEvent, face, grip)
        }}
        onClick={(event) => event.stopPropagation()} />
    </Html>
  )
}
