import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { createEmptyProject } from './editor/factories'
import { useEditorStore } from './editor/store'

vi.mock('./scene/EditorCanvas', () => ({ EditorCanvas: () => <div aria-label="3D-сцена" /> }))

describe('App', () => {
  beforeEach(() => useEditorStore.setState({ project: createEmptyProject(), selectedPartId: null, error: null }))

  it('loads a cabinet template and adds another shelf', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    expect(useEditorStore.getState().project.name).toBe('Тумбочка')
    expect(useEditorStore.getState().project.parts.filter((part) => part.kind === 'shelf')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Додати полицю' }))
    expect(useEditorStore.getState().project.parts.filter((part) => part.kind === 'shelf')).toHaveLength(2)
  })

  it('adds a board and edits its width in millimeters', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    const width = screen.getByRole('spinbutton', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '1200')
    await user.tab()
    expect(useEditorStore.getState().project.parts[0].dimensions.width).toBe(1200)
  })

  it('starts a new project and changes the selected material', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    await user.selectOptions(screen.getByLabelText('Матеріал'), 'plywood-18')
    expect(useEditorStore.getState().project.parts[0].material.name).toBe('Фанера березова')
    await user.click(screen.getByRole('button', { name: 'Новий проєкт' }))
    expect(useEditorStore.getState().project.parts).toHaveLength(0)
  })

  it('refreshes numeric fields when a template is regenerated', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const width = screen.getByRole('spinbutton', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '600')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    expect(screen.getByRole('spinbutton', { name: 'Ширина, мм' })).toHaveValue(764)
  })
})
