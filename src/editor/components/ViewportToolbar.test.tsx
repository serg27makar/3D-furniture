import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { useEditorStore } from '../store'
import { ViewportToolbar, type TransformMode } from './ViewportToolbar'

function Setup() {
  const [mode, setMode] = useState<TransformMode>('move')
  const [scope, setScope] = useState<'part' | 'unit'>('part')
  return (
    <>
      <ViewportToolbar mode={mode} onModeChange={setMode} scope={scope} onScopeChange={setScope} />
      <input type="number" aria-label="Координата" />
      <input type="text" aria-label="Назва" />
      <div contentEditable suppressContentEditableWarning><span>Редактор</span></div>
    </>
  )
}

describe('ViewportToolbar', () => {
  it('keeps the keyboard-accessible face snap setting across mode and viewport changes', async () => {
    const user = userEvent.setup()
    const toolbar = render(<Setup />)
    const snap = screen.getByRole('button', { name: 'Прив’язка граней' })
    expect(snap).toHaveAttribute('aria-pressed', 'true')
    snap.focus()
    await user.keyboard(' ')
    expect(snap).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Крок 10 мм')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Розмір' }))
    toolbar.unmount()
    render(<Setup />)
    const restored = screen.getByRole('button', { name: 'Прив’язка граней' })
    expect(restored).toHaveAttribute('aria-pressed', 'false')
    await user.click(restored)
    expect(useEditorStore.getState().faceSnap).toBe(true)
  })
  it('switches mode with accessible buttons and returns to Move with W', async () => {
    const user = userEvent.setup()
    render(<Setup />)
    const move = screen.getByRole('button', { name: 'Переміщення' })
    const resize = screen.getByRole('button', { name: 'Розмір' })
    expect(move).toHaveAttribute('aria-pressed', 'true')
    expect(move).toHaveAttribute('aria-keyshortcuts', 'W')
    await user.click(resize)
    expect(move).toHaveAttribute('aria-pressed', 'false')
    expect(resize).toHaveAttribute('aria-pressed', 'true')

    await user.keyboard('w')
    expect(move).toHaveAttribute('aria-pressed', 'true')
    expect(resize).toHaveAttribute('aria-pressed', 'false')
    expect(resize).toHaveFocus()
  })

  it('keeps Move and selection scope independently selectable', async () => {
    const user = userEvent.setup()
    render(<Setup />)
    await user.click(screen.getByRole('button', { name: 'Одиниця' }))
    expect(screen.getByRole('button', { name: 'Одиниця' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Переміщення' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('switches to Resize with R outside editable fields', async () => {
    const user = userEvent.setup()
    render(<Setup />)
    const resize = screen.getByRole('button', { name: 'Розмір' })
    await user.click(screen.getByRole('textbox'))
    await user.keyboard('r')
    expect(resize).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('textbox')).toHaveValue('r')
    await user.click(screen.getByRole('button', { name: 'Переміщення' }))
    await user.keyboard('R')
    expect(resize).toHaveAttribute('aria-pressed', 'true')
    expect(resize).toHaveAttribute('aria-keyshortcuts', 'R')
  })

  it('leaves W and focus inside numeric, text and rich-text fields', async () => {
    const user = userEvent.setup()
    render(<Setup />)
    const resize = screen.getByRole('button', { name: 'Розмір' })
    await user.click(resize)
    const coordinate = screen.getByRole('spinbutton')
    await user.click(coordinate)
    await user.keyboard('12w3')
    expect(coordinate).toHaveValue(123)
    expect(coordinate).toHaveFocus()
    expect(resize).toHaveAttribute('aria-pressed', 'true')

    const name = screen.getByRole('textbox')
    await user.click(name)
    await user.keyboard('w')
    expect(name).toHaveValue('w')
    expect(name).toHaveFocus()
    expect(resize).toHaveAttribute('aria-pressed', 'true')

    fireEvent.keyDown(screen.getByText('Редактор'), { key: 'w' })
    expect(resize).toHaveAttribute('aria-pressed', 'true')
  })
})
