import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Axis, PartV2 } from '../../domain/types'
import { at, bandingOverflowFixtures, board, project, unit } from '../../test/placementFixtures'
import { useEditorStore } from '../store'
import { PartsListDialog } from './PartsListDialog'
import { PropertiesPanel } from './PropertiesPanel'

const state = useEditorStore.getState
const thicknessLabel = 'Товщина кромки, мм'
const includeLabel = 'Розміри деталі вже враховують кромку'

function selectBoard(thicknessAxis: Axis) {
  const part = { ...board('Деталь', at(0, 100, 0), 120, 18, 80), thicknessAxis }
  state().replaceProject(project([part]))
  state().selectPart(part.id)
  return part
}

describe('panel banding properties', () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    ['x', 'Нижня', 'Верхня', 'Задня', 'Передня'],
    ['y', 'Ліва', 'Права', 'Задня', 'Передня'],
    ['z', 'Ліва', 'Права', 'Нижня', 'Верхня'],
  ] as const)('maps physical edges to side IDs for thickness along %s', async (axis, ...labels) => {
    const user = userEvent.setup()
    selectBoard(axis)
    render(<PropertiesPanel />)
    const banding = screen.getByRole('group', { name: 'Кромка' })
    for (const [index, label] of labels.entries()) {
      const checkbox = within(banding).getByRole('checkbox', { name: label })
      await user.click(checkbox)
      expect(state().project.looseParts[0].edgeBanding.sides).toEqual([['minU', 'maxU', 'minV', 'maxV'][index]])
      await user.click(checkbox)
    }
    expect(within(banding).getByRole('textbox', { name: thicknessLabel })).toHaveAttribute('inputmode', 'decimal')
  })

  it('commits a decimal thickness once after idle and restores it with history', () => {
    vi.useFakeTimers()
    selectBoard('y')
    render(<PropertiesPanel />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Передня' }))
    const thickness = screen.getByRole('textbox', { name: thicknessLabel })
    fireEvent.change(thickness, { target: { value: '2,5' } })
    act(() => vi.advanceTimersByTime(499))
    expect(state().project.looseParts[0].edgeBanding.thickness).toBe(1)
    act(() => vi.advanceTimersByTime(1))
    fireEvent.blur(thickness)
    expect(state().project.looseParts[0].edgeBanding.thickness).toBe(2.5)
    expect(state().history.undoStack).toHaveLength(2)
    act(() => state().undo())
    expect(thickness).toHaveValue('1')
    act(() => state().redo())
    expect(thickness).toHaveValue('2.5')
  })

  it('keeps the project and history when a band would remove the raw board', async () => {
    const user = userEvent.setup()
    selectBoard('y')
    render(<PropertiesPanel />)
    await user.click(screen.getByRole('checkbox', { name: 'Передня' }))
    await user.click(screen.getByRole('checkbox', { name: includeLabel }))
    const original = state().project
    const field = screen.getByRole('textbox', { name: thicknessLabel })
    await user.clear(field)
    await user.type(field, '80{Enter}')
    expect(state().project).toBe(original)
    expect(state().history.undoStack).toHaveLength(2)
    expect(field).toHaveValue('1')
    expect(state().error).toMatch(/заготовки/)
  })

  it.each(bandingOverflowFixtures())('keeps the project and history when banding would put a $name outside world range',
    ({ initialProject, part, owner, invalidThickness }) => {
      state().replaceProject(initialProject)
      state().selectPart(part.id, owner?.id)
      const before = state()
      act(() => state().updateSelected({ edgeBanding: { ...part.edgeBanding, thickness: invalidThickness } }))
      expect(state().project).toBe(before.project)
      expect(state().history).toBe(before.history)
      expect(state().error).toBeTruthy()
    },
  )
})

it.each([
  { name: 'one out-of-range row', profiles: [['minV', 'maxV']], overflowRows: 1 },
  { name: 'two finite rows with an out-of-range total', profiles: [['minV'], ['maxV']], overflowRows: 0 },
] as const)('reports $name without rendering infinity', ({ profiles, overflowRows }) => {
  const parts = profiles.map((sides, index): PartV2 => ({
    ...board(`Велика панель ${index + 1}`, at(0, 0, 0), 1e308, 18, 80),
    edgeBanding: { sides: [...sides], thickness: 1, includedInFinishedSize: true },
  }))
  state().replaceProject(project(parts))
  render(<PartsListDialog open onClose={() => undefined} />)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getAllByRole('row', { name: /Велика панель/ })).toHaveLength(parts.length)
  expect(within(dialog).queryAllByRole('cell', { name: 'Поза діапазоном' })).toHaveLength(overflowRows)
  expect(within(dialog).getByText('Загальна довжина кромки поза допустимим діапазоном')).toBeInTheDocument()
  expect(dialog).not.toHaveTextContent(/Infinity|∞/)
})

it('lists the finished cut, raw cut, sides and banding requirements for the whole project', () => {
  const banded: PartV2 = {
    ...board('Полиця', at(0, 0, 0), 120, 18, 80),
    edgeBanding: { sides: ['minU', 'maxV'], thickness: 2.5, includedInFinishedSize: true },
  }
  const backing: PartV2 = {
    ...board('Задня стінка', at(0, 0, 0), 120, 80, 18), thicknessAxis: 'z',
    edgeBanding: { sides: ['minV'], thickness: 2.5, includedInFinishedSize: false },
  }
  state().replaceProject(project(
    [backing, board('Дошка', at(0, 0, 0), 40, 18, 20)],
    [unit('Меблі', at(0, 0, 0), [banded])],
  ))
  render(<PartsListDialog open onClose={() => undefined} />)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('columnheader', { name: /Готовий розмір/ })).toBeInTheDocument()
  expect(within(dialog).getByRole('columnheader', { name: /Розмір заготовки/ })).toBeInTheDocument()
  const rowCells = (name: RegExp) =>
    within(within(dialog).getByRole('row', { name })).getAllByRole('cell').map((cell) => cell.textContent)
  expect(rowCells(/Полиця/)).toEqual(['Полиця', '120 × 18 × 80', '117,5 × 18 × 77,5', 'Board', 'Ліва, Передня', '2,5', '197,5'])
  expect(rowCells(/Задня стінка/)).toEqual(['Задня стінка', '120 × 82,5 × 18', '120 × 80 × 18', 'Board', 'Нижня', '2,5', '120'])
  expect(rowCells(/Дошка/)).toEqual(['Дошка', '40 × 18 × 20', '40 × 18 × 20', 'Board', '—', '—', '0'])
  expect(within(dialog).getByText('Усього кромки — 317,5 мм')).toBeInTheDocument()
})
