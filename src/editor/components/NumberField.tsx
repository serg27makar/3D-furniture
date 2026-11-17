import { useEffect, useEffectEvent, useState } from 'react'

interface NumberDraft {
  text: string
  incomplete?: boolean
  committedValue?: number
}

const commitDelay = 500

export function NumberField({ label, value, min, onCommit }: { label: string; value: number; min?: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<NumberDraft | null>(null)
  const commit = (keepText: boolean) => {
    if (!keepText) setDraft(null)
    if (!draft || draft.incomplete || draft.committedValue !== undefined || draft.text.trim() === '') return
    const next = Number(draft.text)
    if (!Number.isFinite(next) || (min !== undefined && next < min)) return
    if (keepText) setDraft({ text: draft.text, committedValue: next })
    onCommit(next)
  }
  const commitOnIdle = useEffectEvent((scheduledDraft: NumberDraft) => {
    if (draft === scheduledDraft) commit(true)
  })
  useEffect(() => {
    if (!draft || draft.incomplete || draft.committedValue !== undefined) return
    const timer = window.setTimeout(() => commitOnIdle(draft), commitDelay)
    return () => window.clearTimeout(timer)
  }, [draft])

  // Keep intentional decimal formatting through an idle commit, until the model changes elsewhere.
  const display = draft && (draft.committedValue === undefined || draft.committedValue === value) ? draft.text : String(value)
  return (
    <label>{label}
      <input aria-label={label} type="number" min={min} step="any" value={display}
        onChange={(event) => setDraft({ text: event.currentTarget.value })}
        onInput={(event) => {
          const text = event.currentTarget.value
          const { data } = event.nativeEvent as InputEvent
          // The browser hides a dangling decimal separator from value and does not fire React's onChange.
          if ((data === '.' || data === ',') && !text.includes('.')) setDraft({ text, incomplete: true })
          else if (draft?.incomplete && draft.text === text) setDraft({ text })
        }}
        onBlur={() => commit(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
          if (event.key === 'Escape' && draft !== null) {
            event.preventDefault()
            setDraft(null)
          }
        }} />
    </label>
  )
}
