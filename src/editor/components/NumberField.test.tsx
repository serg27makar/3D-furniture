import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NumberField } from './NumberField'

describe('NumberField live editing', () => {
  afterEach(() => vi.useRealTimers())

  it.each([['24,25', 24.25], ['-.25', -0.25], ['2.4e2', 240]] as const)(
    'parses the complete draft %s as %s after idle',
    (text, number) => {
      vi.useFakeTimers()
      const onCommit = vi.fn()
      render(<NumberField label="Розмір" value={40} onCommit={onCommit} />)
      fireEvent.change(screen.getByLabelText('Розмір'), { target: { value: text } })
      act(() => vi.advanceTimersByTime(500))
      expect(onCommit).toHaveBeenCalledExactlyOnceWith(number)
    },
  )

  it.each(['', '-', '.', '-.', '24.', '24,', '1e', '0x18', '1e309'])('ignores incomplete or invalid draft "%s"', (text) => {
    vi.useFakeTimers()
    const onCommit = vi.fn()
    render(<NumberField label="Розмір" value={40} onCommit={onCommit} />)
    const input = screen.getByLabelText('Розмір')
    input.focus()
    fireEvent.change(input, { target: { value: text } })
    act(() => vi.advanceTimersByTime(500))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onCommit).not.toHaveBeenCalled()
    expect((input as HTMLInputElement).value).toBe('40')
  })

  it('commits 500 ms after the last edit while retaining focus and the typed decimal', () => {
    vi.useFakeTimers()
    const onCommit = vi.fn()
    const field = (value: number) => <NumberField label="Ширина" value={value} min={0.001} onCommit={onCommit} />
    const { rerender } = render(field(800))
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Ширина' })
    input.focus()
    fireEvent.change(input, { target: { value: '937' } })
    act(() => vi.advanceTimersByTime(499))
    expect(onCommit).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '937.20' } })
    act(() => vi.advanceTimersByTime(499))
    expect(onCommit).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(937.2)
    rerender(field(937.2))
    expect(input.value).toBe('937.20')
    expect(input).toHaveFocus()

    rerender(field(950))
    expect(input).toHaveValue('950')
    fireEvent.blur(input)
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('keeps invalid drafts and a canceled edit out of the idle commit', () => {
    vi.useFakeTimers()
    const onCommit = vi.fn()
    render(<NumberField label="Ширина" value={800} min={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('textbox', { name: 'Ширина' })
    input.focus()
    fireEvent.change(input, { target: { value: '0' } })
    act(() => vi.advanceTimersByTime(500))
    expect(onCommit).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '912' } })
    act(() => vi.advanceTimersByTime(499))
    fireEvent.keyDown(input, { key: 'Escape' })
    act(() => vi.advanceTimersByTime(1))
    expect(input).toHaveValue('800')
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('commits the complete exact value once on Enter and keeps intermediate values in the draft', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(<NumberField label="Ширина" value={800} min={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('textbox', { name: 'Ширина' })
    await user.clear(input)
    await user.type(input, '937.25')
    expect(input).toHaveValue('937.25')
    expect(input).toHaveFocus()
    expect(onCommit).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(937.25)
  })

  it('discards an edited value on Escape and skips a subsequent blur commit', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(<NumberField label="Ширина" value={800} min={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('textbox', { name: 'Ширина' })
    await user.clear(input)
    await user.type(input, '812')
    await user.keyboard('{Escape}')
    expect(input).toHaveValue('800')
    await user.tab()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('keeps invalid drafts out of the model and restores the authoritative value on blur', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(<NumberField label="Ширина" value={800} min={0.001} onCommit={onCommit} />)
    const input = screen.getByRole('textbox', { name: 'Ширина' })
    await user.clear(input)
    expect(onCommit).not.toHaveBeenCalled()
    await user.tab()
    expect(input).toHaveValue('800')
  })
})
