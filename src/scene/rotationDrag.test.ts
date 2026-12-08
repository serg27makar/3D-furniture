import { expect, it } from 'vitest'
import { useEditorStore } from '../editor/store'
import { at, board, project } from '../test/placementFixtures'
import { beginRotateDrag } from './transformAdapter'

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