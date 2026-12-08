import type { ThreeEvent } from '@react-three/fiber'
import { describe, expect, it, vi } from 'vitest'
import { at, board } from '../test/placementFixtures'
import { PartMesh } from './PartMesh'

describe('part mesh selection', () => {
  it('forwards modifier clicks and stops propagation', () => {
    const onSelect = vi.fn()
    const stopPropagation = vi.fn()
    const part = board('board', at(0, 0, 0), 120, 18, 80)
    const mesh = PartMesh({ part, selected: true, onSelect })
    const click = mesh.props.onClick as (event: ThreeEvent<MouseEvent>) => void
    click({ stopPropagation, ctrlKey: false, shiftKey: false } as unknown as ThreeEvent<MouseEvent>)
    click({ stopPropagation, ctrlKey: true, shiftKey: false } as unknown as ThreeEvent<MouseEvent>)
    click({ stopPropagation, ctrlKey: false, shiftKey: true } as unknown as ThreeEvent<MouseEvent>)
    expect(onSelect.mock.calls).toEqual([['board', false], ['board', true], ['board', true]])
    expect(stopPropagation).toHaveBeenCalledTimes(3)
  })
})