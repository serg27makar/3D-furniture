import { expect, it } from 'vitest'
import { useEditorStore } from '../editor/store'
import { at, board, project } from '../test/placementFixtures'
import { beginRotateDrag, getRotationOrigin } from './transformAdapter'
import { Euler, Quaternion, Vector3 } from 'three'

it('previews rotation in degrees, commits one history entry and restores orbit', () => {
  const state = useEditorStore.getState
  state().replaceProject(project([board('part', at(0, 100, 0), 120, 18, 80)]))
  state().selectPart('part')
  const orbit = { enabled: true }
  const drag = beginRotateDrag(orbit)
  expect(orbit.enabled).toBe(false)
  drag.preview({ x: 0, y: 0, z: Math.PI / 4 })
  drag.preview({ x: 0, y: 0, z: Math.PI / 2 })
  expect(state().project.looseParts[0].rotation?.z).toBeCloseTo(90)
  drag.commit()
  expect(orbit.enabled).toBe(true)
  state().undo()
  expect(state().project.looseParts[0].rotation).toBeUndefined()
  state().redo()
  expect(state().project.looseParts[0].rotation?.z).toBeCloseTo(90)
})

it('cancels a rotation without recording it', () => {
  const state = useEditorStore.getState
  state().replaceProject(project([board('part', at(0, 100, 0), 120, 18, 80)]))
  state().selectPart('part')
  const drag = beginRotateDrag(null)
  drag.preview({ x: 1, y: 0, z: 0 })
  drag.cancel()
  expect(state().project.looseParts[0].rotation).toBeUndefined()
  expect(state().preview).toBeNull()
})

it('rounds mouse rotation to tenths of a degree', () => {
  const state = useEditorStore.getState
  state().replaceProject(project([board('part', at(0, 100, 0), 120, 18, 80)]))
  state().selectPart('part')
  const drag = beginRotateDrag(null)
  drag.preview({ x: 12.34 * Math.PI / 180, y: -7.86 * Math.PI / 180, z: 0 })
  expect(state().project.looseParts[0].rotation).toEqual({ x: 12.3, y: -7.9, z: 0 })
  drag.commit()
})

it('previews a mouse angle around the selected local edge and undoes it', () => {
  const state = useEditorStore.getState
  const base = { x: 20, y: 0, z: 10 }
  const edge = { axis: 'y', first: 'min', second: 'max' } as const
  state().replaceProject(project([{ ...board('door', at(0, 100, 0), 120, 180, 18), rotation: base, rotationEdge: edge, edgeRotationAngle: 0 }]))
  state().selectPart('door')
  const drag = beginRotateDrag(null)
  const result = new Quaternion().setFromEuler(new Euler(20 * Math.PI / 180, 0, 10 * Math.PI / 180))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 3))
  drag.preview(new Euler().setFromQuaternion(result), result)
  expect(state().project.looseParts[0].edgeRotationAngle).toBe(60)
  drag.commit()
  state().undo()
  expect(state().project.looseParts[0].edgeRotationAngle).toBe(0)
})

it('puts the rotate gizmo on the selected edge of a unit part', () => {
  const p = project([])
  p.units = [{ id: 'unit', name: 'Unit', templateId: 'custom', templateVersion: 1, params: {},
    position: at(1000, 0, 200), parts: [{ ...board('door', at(100, 200, 300), 400, 600, 18),
      rotationEdge: { axis: 'y', first: 'max', second: 'max' } }] }]
  expect(getRotationOrigin(p, { type: 'part', unitId: 'unit', partId: 'door' })).toEqual({ x: 1.3, y: 0.2, z: 0.509 })
})

it('keeps full turns when mouse rotation follows a typed hinge angle', () => {
  const state = useEditorStore.getState
  const edge = { axis: 'y', first: 'min', second: 'max' } as const
  state().replaceProject(project([{ ...board('door', at(0, 100, 0), 120, 180, 18), rotationEdge: edge, edgeRotationAngle: 450 }]))
  state().selectPart('door')
  const drag = beginRotateDrag(null)
  const quaternion = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 91 * Math.PI / 180)
  drag.preview(new Euler().setFromQuaternion(quaternion), quaternion)
  expect(state().project.looseParts[0].edgeRotationAngle).toBe(451)
  drag.commit()
})
