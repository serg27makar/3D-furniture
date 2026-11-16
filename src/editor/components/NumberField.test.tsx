import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { NumberField } from './NumberField'

describe('NumberField live editing', () => {
  it('commits each valid value before the field loses focus', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(<NumberField label="Ширина" value={800} min={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton', { name: 'Ширина' })
    await user.clear(input)
    await user.type(input, '9')
    expect(onCommit).toHaveBeenLastCalledWith(9)
    expect(input).toHaveFocus()
  })

  it('keeps invalid drafts out of the model and restores the authoritative value on blur', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(<NumberField label="Ширина" value={800} min={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('spinbutton', { name: 'Ширина' })
    await user.clear(input)
    expect(onCommit).not.toHaveBeenCalled()
    await user.tab()
    expect(input).toHaveValue(800)
  })
})
