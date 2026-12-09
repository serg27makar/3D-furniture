import type { ThreeEvent } from '@react-three/fiber'
import { describe, expect, it, vi } from 'vitest'
import { at, board } from '../test/placementFixtures'
import { PartMesh } from './PartMesh'
import { RotationEdgeHandles, RotationEdgePreview } from './RotationEdgeHandles'
import { nearestRotationEdge } from './rotationEdgePicker'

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

  it('renders edge-rotated geometry around the physical pivot', () => {
    const part = { ...board('door', at(100, 200, 300), 400, 600, 18),
      rotationEdge: { axis: 'y', first: 'max', second: 'max' } as const, edgeRotationAngle: 90 }
    const mesh = PartMesh({ part, selected: true })
    expect(mesh.props.position).toEqual([0.3, 0.2, 0.309])
    const rotated = mesh.props.children
    expect(rotated.props.quaternion).toBeDefined()
    expect(rotated.props.children.props.position[0]).toBeCloseTo(-0.2)
    expect(rotated.props.children.props.position[1]).toBeCloseTo(0)
    expect(rotated.props.children.props.position[2]).toBeCloseTo(-0.009)
  })

  it('offers twelve clickable edge handles in rotation mode', () => {
    const part = board('door', at(0, 100, 0), 120, 180, 18)
    const onSelect = vi.fn()
    const handles = RotationEdgeHandles({ part, onSelect })
    expect(handles.props.children).toHaveLength(12)
    const click = handles.props.children[0].props.onClick
    const stopPropagation = vi.fn()
    click({ stopPropagation })
    expect(stopPropagation).toHaveBeenCalledOnce()
    expect(onSelect).toHaveBeenCalledWith({ axis: 'x', first: 'min', second: 'min' })
  })

  it('marks the midpoint of the active hinge', () => {
    const part = { ...board('door', at(0, 100, 0), 120, 180, 18),
      rotationEdge: { axis: 'y', first: 'min', second: 'max' } as const }
    const handles = RotationEdgeHandles({ part, onSelect: vi.fn() })
    expect(handles.props.children).toHaveLength(13)
    expect(handles.props.children[12].props.position).toEqual([-0.06, 0, 0.009])
  })

  it('recognizes a click near a front edge even when the panel face gets the ray first', () => {
    const part = board('door', at(0, 450, 0), 400, 600, 18)
    expect(nearestRotationEdge(part, at(-194, 80, 9))).toEqual({ axis: 'y', first: 'min', second: 'max' })
    expect(nearestRotationEdge(part, at(0, 0, 9))).toBeUndefined()
  })

  it('renders the hovered edge and pivot without changing part geometry', () => {
    const part = board('door', at(0, 100, 0), 120, 180, 18)
    const edge = { axis: 'y', first: 'min', second: 'max' } as const
    const preview = RotationEdgePreview({ part, edge })
    expect(preview.props.children[0].props.name).toBe('rotation-edge-preview')
    expect(preview.props.children[0].props.position).toEqual([-0.06, 0, 0.009])
    expect(preview.props.children[1].props.position).toEqual([-0.06, 0, 0.009])
    expect(part.rotationEdge).toBeUndefined()
  })
})
