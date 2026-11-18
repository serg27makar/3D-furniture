import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { at, board, pickPart, project } from '../../test/placementFixtures'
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

it('corrects only the latest released part, falling back to the earlier warning with exact Undo and Redo', async () => {
  state().replaceProject(project([
    board('A', at(0, 25, 50), 100, 50, 100), board('stop A', at(150, 25, 50), 100, 50, 100),
    board('B', at(0, 225, 50), 100, 50, 100), board('stop B', at(163, 225, 50), 100, 50, 100),
  ]))
  render(<Notice />)
  act(() => {
    dragBoardTo('A', 0.08)
    dragBoardTo('B', 0.08)
    state().selectPart('stop A')
  })
  const before = state().project
  const previousWarnings = state().collisionSelections
  const undoCount = state().history.undoStack.length
  expect(before.looseParts[2].localPosition.x).toBe(80)

  const button = screen.getByRole('button', { name: 'Виправити автоматично' })
  button.focus()
  await userEvent.keyboard('{Enter}')
  const after = state().project
  expect(after.looseParts[2].localPosition.x).toBe(63)
  expect(after.looseParts[0]).toBe(before.looseParts[0])
  expect(state().selection).toEqual(pickPart('stop A'))
  expect(state().history.undoStack).toHaveLength(undoCount + 1)
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
  expect(screen.getByRole('status')).toHaveTextContent('Положення виправлено')

  act(() => state().undo())
  expect(state().project).toBe(before)
  expect(state().collisionSelections).toBe(previousWarnings)
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 17 мм')
  expect(screen.getByRole('status')).not.toHaveTextContent('Положення виправлено')

  act(() => state().redo())
  expect(state().project).toBe(after)
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')
})

it('reports the unavailable correction without making a document edit', async () => {
  state().replaceProject(project([
    board('moving', at(0, 450, 0), 200, 60, 200), board('target', at(300, 450, 0), 1400, 1200, 1200),
  ]))
  render(<Notice />)
  act(() => dragBoardTo('moving', 0.3))
  const before = state().project
  const history = state().history

  await userEvent.click(screen.getByRole('button', { name: 'Виправити автоматично' }))

  expect(screen.getByRole('status')).toHaveTextContent('Безпечне автоматичне положення не знайдено')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(state().project).toBe(before)
  expect(state().history).toBe(history)
})

it('checks current geometry when the original warning still has a different overlap', () => {
  state().replaceProject(project([
    board('moving', at(0, 25, 50), 100, 50, 100), board('stop', at(150, 25, 50), 100, 50, 100),
  ]))
  dragBoardTo('moving', 0.08)
  const warning = state().collisionSelections[0]
  state().movePart(pickPart('stop'), at(170, 25, 50))

  expect(state().correctCollision).toBeTypeOf('function')
  expect(state().correctCollision(warning)).toMatchObject({ kind: 'safe' })
  expect(state().project.looseParts[0].localPosition.x).toBe(70)
})

it('ignores an action for a warning that has already fallen back to another part', () => {
  state().replaceProject(project([
    board('A', at(0, 25, 50), 100, 50, 100), board('stop A', at(150, 25, 50), 100, 50, 100),
    board('B', at(0, 225, 50), 100, 50, 100), board('stop B', at(160, 225, 50), 100, 50, 100),
  ]))
  dragBoardTo('A', 0.08)
  dragBoardTo('B', 0.08)
  const stale = state().collisionSelections[0]
  state().movePart(pickPart('stop B'), at(400, 225, 50))
  const before = state().project
  const history = state().history

  expect(state().correctCollision).toBeTypeOf('function')
  expect(state().correctCollision(stale)).toEqual({ kind: 'unavailable', reason: 'stale-warning' })
  expect(state().collisionSelections).toEqual([pickPart('A')])
  expect(state().project).toBe(before)
  expect(state().history).toBe(history)
})

it('keeps a held Space activation tied to the warning that had focus at keydown', async () => {
  state().replaceProject(project([
    board('A', at(0, 25, 50), 100, 50, 100), board('stop A', at(150, 25, 50), 100, 50, 100),
    board('B', at(0, 225, 50), 100, 50, 100), board('stop B', at(163, 225, 50), 100, 50, 100),
  ]))
  render(<Notice />)
  act(() => {
    dragBoardTo('A', 0.08)
    dragBoardTo('B', 0.08)
  })
  const user = userEvent.setup()
  screen.getByRole('button', { name: 'Виправити автоматично' }).focus()
  await user.keyboard('[Space>]')
  act(() => state().movePart(pickPart('stop B'), at(400, 225, 50)))
  const before = state().project
  const history = state().history
  expect(screen.getByRole('status')).toHaveTextContent('Перетин 30 мм')

  await user.keyboard('[/Space]')

  expect(screen.getByRole('status')).toHaveTextContent('Цей перетин уже не актуальний')
  expect(state().project).toBe(before)
  expect(state().history).toBe(history)
})
