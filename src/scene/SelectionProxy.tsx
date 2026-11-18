import { useLayoutEffect, useState, type RefObject } from 'react'
import { Group } from 'three'
import { useThree } from '@react-three/fiber'
import { MoveGizmo } from './MoveGizmo'
import type { MoveTarget } from './transformAdapter'

interface SelectionProxyProps {
  target: MoveTarget
  moveEnabled: boolean
  orbit: RefObject<{ enabled: boolean } | null>
}

export function SelectionProxy({ target, moveEnabled, orbit }: SelectionProxyProps) {
  const [proxy] = useState(() => new Group())
  const invalidate = useThree((state) => state.invalidate)
  const { x, y, z } = target.origin

  useLayoutEffect(() => {
    proxy.position.set(x, y, z)
    invalidate()
  }, [proxy, x, y, z, invalidate])

  return (
    <>
      <primitive object={proxy} />
      <MoveGizmo proxy={proxy} enabled={moveEnabled} orbit={orbit} />
    </>
  )
}
