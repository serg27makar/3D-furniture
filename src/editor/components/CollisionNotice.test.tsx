import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { at, board, project } from '../../test/placementFixtures'
import { beginMoveDrag, getMoveTarget } from '../../scene/transformAdapter'
import { useCommittedCollision } from '../../scene/useCommittedCollision'
import { useEditorStore } from '../store'
import { CollisionNotice } from './CollisionNotice'

const state = useEditorStore.getState

function Notice() {
  return <CollisionNotice collision={useCommittedCollision()} />
}

function dragBoardTo(partId: string, x: number) {
  state().selectPart(partId)
  const target = getMoveTarget(state().project, state().selection)!
  const drag = beginMoveDrag(target, 'X', null)
  drag.preview({ ...target.origin, x })
  drag.commit()
}

it('keeps a committed overlap visible without taking focus and clears the warning on undo', async () => {
  state().replaceProject(project([board('moving', at(0, 25, 50), 100, 50, 100), board('target', at(150, 25, 50), 100, 50, 100)]))
  state().selectPart('moving')
  render(<><button type="button" onClick={() => state().selectPart('target')}>Вибрати іншу деталь</button><Notice /></>)
  const target = getMoveTarget(state().project, state().selection)!
  const drag = beginMoveDrag(target, 'X', null)
  act(() => drag.preview({ ...target.origin, x: 0.08 }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  act(() => drag.commit())
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Вибрати іншу деталь' }))
  expect(state().selection).toMatchObject({ partId: 'target' })
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  act(() => state().undo())
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('restores the previous unresolved warning on undo and the latest one on redo', () => {
  state().replaceProject(project([
    board('A', at(0, 25, 50), 100, 50, 100), board('stop A', at(150, 25, 50), 100, 50, 100),
    board('B', at(0, 225, 50), 100, 50, 100), board('stop B', at(160, 225, 50), 100, 50, 100),
  ]))
  render(<Notice />)

  act(() => dragBoardTo('A', 0.08))
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  act(() => dragBoardTo('B', 0.08))
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 20 мм')
  act(() => state().selectPart('stop A'))
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 20 мм')

  act(() => state().undo())
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  act(() => state().redo())
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 20 мм')

  act(() => dragBoardTo('B', 0))
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  act(() => state().movePart({ type: 'part', partId: 'stop A' }, at(300, 25, 50)))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  act(() => state().undo())
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  act(() => state().redo())
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it.each(['new', 'open'] as const)('clears warning provenance on %s project', (action) => {
  state().replaceProject(project([board('moving', at(0, 25, 50), 100, 50, 100), board('target', at(150, 25, 50), 100, 50, 100)]))
  render(<Notice />)
  act(() => dragBoardTo('moving', 0.08))
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')

  const collidingProject = state().project
  act(() => {
    if (action === 'new') state().newProject()
    else state().replaceProject(collidingProject)
  })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(state().history.undoStack).toHaveLength(0)
})
