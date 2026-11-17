import { useEffect, useEffectEvent, useState } from 'react'
import { useEditorStore } from '../store'

interface NumberDraft {
  text: string
  revision: number
  committedValue?: number
}

const commitDelay = 500

function parseNumber(text: string): number | undefined {
  const trimmed = text.trim()
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return
  const number = Number(trimmed.replace(',', '.'))
  if (Number.isFinite(number)) return number
}

export function NumberField({ label, value, min, onCommit }: { label: string; value: number; min?: number; onCommit: (value: number) => void }) {
  const revision = useEditorStore((state) => state.documentRevision)
  const [edit, setDraft] = useState<NumberDraft | null>(null)
  const draft = edit?.revision === revision ? edit : null

  const commit = (keepText: boolean) => {
    if (!keepText) setDraft(null)
    const { documentRevision, preview } = useEditorStore.getState()
    if (!draft || draft.committedValue !== undefined || draft.revision !== documentRevision || preview?.pointerTransform) return
    const next = parseNumber(draft.text)
    if (next === undefined || (min !== undefined && next < min)) return
    onCommit(next)
    if (keepText) setDraft({ text: draft.text, revision: useEditorStore.getState().documentRevision, committedValue: next })
  }
  const commitOnIdle = useEffectEvent((scheduledDraft: NumberDraft) => {
    if (draft === scheduledDraft) commit(true)
  })
  useEffect(() => {
    if (!draft || draft.committedValue !== undefined) return
    const timer = window.setTimeout(() => commitOnIdle(draft), commitDelay)
    return () => window.clearTimeout(timer)
  }, [draft])

  // Keep intentional decimal formatting through an idle commit, until the model changes elsewhere.
  const display = draft && (draft.committedValue === undefined || draft.committedValue === value) ? draft.text : String(value)
  return (
    <label>{label}
      <input aria-label={label} type="text" inputMode="decimal" value={display}
        onChange={(event) => setDraft({ text: event.currentTarget.value, revision })}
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
