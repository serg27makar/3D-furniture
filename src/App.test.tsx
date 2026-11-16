import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useEditorStore } from './editor/store'

vi.mock('./scene/EditorCanvas', () => ({ EditorCanvas: () => <div aria-label="3D-сцена" /> }))

describe('App', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('loads a cabinet template and adds another shelf', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const [cabinet] = useEditorStore.getState().project.units
    expect(cabinet.name).toBe('Тумбочка')
    expect(cabinet.parts.filter((part) => part.kind === 'shelf')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Додати полицю' }))
    expect(useEditorStore.getState().project.units[0].parts.filter((part) => part.kind === 'shelf')).toHaveLength(2)
  })

  it('adds a board and edits its width in millimeters', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    const width = screen.getByRole('spinbutton', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '1200')
    await user.tab()
    expect(useEditorStore.getState().project.looseParts[0].dimensions.width).toBe(1200)
  })

  it('starts a new project and changes the selected material', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    await user.selectOptions(screen.getByLabelText('Матеріал'), 'plywood-18')
    expect(useEditorStore.getState().project.looseParts[0].material.name).toBe('Фанера березова')
    await user.click(screen.getByRole('button', { name: 'Новий проєкт' }))
    expect(useEditorStore.getState().project.looseParts).toHaveLength(0)
  })

  it('adds a second standard cabinet after editing the first one', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const width = screen.getByRole('spinbutton', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '600')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    expect(screen.getByRole('spinbutton', { name: 'Ширина, мм' })).toHaveValue(764)
    const { units } = useEditorStore.getState().project
    expect(units.map((unit) => unit.parts.find((part) => part.role === 'shelf-1')?.dimensions.width)).toEqual([600, 764])
  })

  it('refreshes the selected shelf fields when the cabinet is resized', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const before = useEditorStore.getState()
    const [cabinet] = before.project.units
    expect(screen.getByRole('spinbutton', { name: 'Ширина, мм' })).toHaveValue(764)
    expect(screen.getByRole('spinbutton', { name: 'Y, мм' })).toHaveValue(450)

    act(() => before.resizeUnit(cabinet.id, { width: 900, height: 1200 }))

    const after = useEditorStore.getState()
    expect(after.selection).toEqual(before.selection)
    expect(after.project.units[0].parts.find((part) => part.role === 'shelf-1')).toMatchObject({
      dimensions: { width: 864 },
      localPosition: { y: 600 },
    })
    expect(screen.getByRole('spinbutton', { name: 'Ширина, мм' })).toHaveValue(864)
    expect(screen.getByRole('spinbutton', { name: 'Y, мм' })).toHaveValue(600)
  })
})
