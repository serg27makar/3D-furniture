import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditorStore } from '../store'
import { LibraryPanel } from './LibraryPanel'

describe('project object tree', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('collapses one unit without changing the selection or hiding its neighbor', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    store.addUnit('cabinet')
    const selection = useEditorStore.getState().selection
    const user = userEvent.setup()
    render(<LibraryPanel />)
    const tree = within(screen.getByRole('region', { name: 'Об’єкти проєкту' }))
    const toggle = tree.getByRole('button', { name: 'Деталі: Тумбочка' })

    expect(tree.getAllByRole('button', { name: 'Полиця 1' })).toHaveLength(2)
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(tree.getAllByRole('button', { name: 'Полиця 1' })).toHaveLength(1)
    expect(useEditorStore.getState().selection).toEqual(selection)
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(tree.getAllByRole('button', { name: 'Полиця 1' })).toHaveLength(2)
  })

  it('selects a unit and its child with typed ownership and reflects a part selected from the scene', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    store.addUnit('cabinet')
    const [first, second] = useEditorStore.getState().project.units
    const secondShelf = second.parts.find((part) => part.role === 'shelf-1')!
    const user = userEvent.setup()
    render(<LibraryPanel />)
    const tree = within(screen.getByRole('region', { name: 'Об’єкти проєкту' }))
    const firstButton = tree.getByRole('button', { name: 'Тумбочка' })

    await user.click(firstButton)
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: first.id })
    expect(firstButton).toHaveAttribute('aria-pressed', 'true')

    const [firstShelf] = tree.getAllByRole('button', { name: 'Полиця 1' })
    await user.click(firstShelf)
    expect(useEditorStore.getState().selection).toEqual({ type: 'part', unitId: first.id, partId: first.parts.find((part) => part.role === 'shelf-1')!.id })
    expect(firstButton).toHaveAttribute('aria-pressed', 'false')
    expect(firstShelf).toHaveAttribute('aria-pressed', 'true')

    await user.click(tree.getByRole('button', { name: 'Деталі: Тумбочка 2' }))
    act(() => store.selectPart(secondShelf.id, second.id))
    expect(tree.getByRole('button', { name: 'Деталі: Тумбочка 2' })).toHaveAttribute('aria-expanded', 'true')
    expect(firstShelf).toHaveAttribute('aria-pressed', 'false')
    expect(tree.getAllByRole('button', { name: 'Полиця 1' })[1]).toHaveAttribute('aria-pressed', 'true')
  })

  it('lists and selects loose parts without assigning them to a unit', async () => {
    const store = useEditorStore.getState()
    store.addBoard()
    const [board] = useEditorStore.getState().project.looseParts
    store.selectPart(null)
    const user = userEvent.setup()
    render(<LibraryPanel />)
    const looseParts = within(screen.getByRole('list', { name: 'Окремі деталі' }))

    const boardButton = looseParts.getByRole('button', { name: board.name })
    await user.click(boardButton)
    expect(useEditorStore.getState().selection).toEqual({ type: 'part', partId: board.id })
    expect(boardButton).toHaveAttribute('aria-pressed', 'true')
  })

  it('reopens a collapsed branch when the viewport reselects the same part', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [unit] = useEditorStore.getState().project.units
    const shelf = unit.parts.find((part) => part.role === 'shelf-1')!
    const user = userEvent.setup()
    render(<LibraryPanel />)
    const disclosure = screen.getByRole('button', { name: 'Деталі: Тумбочка' })

    act(() => store.selectPart(shelf.id, unit.id))
    await user.click(disclosure)
    act(() => store.moveUnit(unit.id, { x: 50, y: 0, z: -100 }))
    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: shelf.name })).not.toBeInTheDocument()
    expect(useEditorStore.getState().selection).toEqual({ type: 'part', partId: shelf.id, unitId: unit.id })

    act(() => store.selectPart(shelf.id, unit.id))
    expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: shelf.name })).toHaveAttribute('aria-pressed', 'true')
  })

  it('indicates the selected descendant on a collapsed disclosure', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const user = userEvent.setup()
    render(<LibraryPanel />)
    const disclosure = screen.getByRole('button', { name: 'Деталі: Тумбочка' })

    await user.click(screen.getByRole('button', { name: 'Полиця 1' }))
    await user.click(disclosure)
    expect(disclosure).toHaveAccessibleDescription('Вибрано деталь')
    expect(screen.getByRole('button', { name: 'Тумбочка' })).toHaveAttribute('aria-pressed', 'false')

    act(() => store.selectPart(null))
    expect(disclosure).not.toHaveAccessibleDescription()
    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  })

  it('uses the multiple-selection contract for modified clicks and highlights every selected part', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    store.addBoard()
    const unit = useEditorStore.getState().project.units[0]
    const part = unit.parts[0]
    const loose = useEditorStore.getState().project.looseParts[0]
    const togglePart = vi.fn()
    const selectPart = vi.spyOn(useEditorStore.getState(), 'selectPart')
    act(() => useEditorStore.setState({ selectedParts: [
      { type: 'part', partId: part.id, unitId: unit.id },
      { type: 'part', partId: loose.id },
    ], togglePart } as never))
    const view = render(<LibraryPanel />)
    const partButton = screen.getByRole('button', { name: part.name })
    const looseButton = within(screen.getByRole('list', { name: 'Окремі деталі' })).getByRole('button', { name: loose.name })
    expect(partButton).toHaveAttribute('aria-pressed', 'true')
    expect(looseButton).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(partButton, { ctrlKey: true })
    fireEvent.click(looseButton, { shiftKey: true })
    expect(togglePart).toHaveBeenNthCalledWith(1, part.id, unit.id)
    expect(togglePart).toHaveBeenNthCalledWith(2, loose.id)
    fireEvent.click(partButton)
    expect(selectPart).toHaveBeenCalledWith(part.id, unit.id)
    fireEvent.click(screen.getByRole('button', { name: `Деталі: ${unit.name}` }))
    expect(screen.getByRole('button', { name: `Деталі: ${unit.name}` })).toHaveAccessibleDescription('Вибрано деталь')
    view.unmount()
    selectPart.mockRestore()
    useEditorStore.setState({ selectedParts: undefined, togglePart: undefined } as never)
  })
})
