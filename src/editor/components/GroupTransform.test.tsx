import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { at, board, project } from '../../test/placementFixtures'
import { beginMoveDrag, beginRotateDrag, getMoveTarget } from '../../scene/transformAdapter'
import { useEditorStore } from '../store'
import { PropertiesPanel } from './PropertiesPanel'

function selectTwo() {
  const state = useEditorStore.getState
  state().replaceProject(project([board('a', at(0, 100, 0), 100, 18, 80), board('b', at(200, 100, 0), 100, 18, 80)]))
  state().selectPart('a')
  state().togglePart('b')
  return state
}

it('edits both parts as one operation and preserves the group through undo and redo', () => {
  const state = selectTwo()
  render(<PropertiesPanel />)
  const field = screen.getByLabelText('Зсув X, мм')
  fireEvent.change(field, { target: { value: '20' } })
  fireEvent.blur(field)
  expect(state().project.looseParts.map((part) => part.localPosition.x)).toEqual([20, 220])
  state().undo()
  expect(state().project.looseParts.map((part) => part.localPosition.x)).toEqual([0, 200])
  expect(state().selectedParts).toHaveLength(2)
  state().redo()
  expect(state().project.looseParts.map((part) => part.localPosition.x)).toEqual([20, 220])
})

it('moves and rotates the whole group with pointer previews and cancellation', () => {
  const state = selectTwo()
  const target = getMoveTarget(state().project, state().selection, state().selectedParts)!
  const move = beginMoveDrag(target, 'X', null)
  move.preview({ ...target.origin, x: target.origin.x + 0.02 })
  expect(state().project.looseParts[0].localPosition.x).toBeCloseTo(20)
  expect(state().project.looseParts[1].localPosition.x).toBeCloseTo(220)
  move.cancel()
  expect(state().project.looseParts.map((part) => part.localPosition.x)).toEqual([0, 200])
  const rotate = beginRotateDrag(null)
  rotate.preview({ x: 0, y: 0, z: Math.PI / 2 })
  expect(state().project.looseParts.map((part) => part.rotation?.z)).toEqual([90, 90])
  rotate.commit()
  state().undo()
  expect(state().project.looseParts.map((part) => part.rotation)).toEqual([undefined, undefined])
})