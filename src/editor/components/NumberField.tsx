import { useState } from 'react'

export function NumberField({ label, value, min, onCommit }: { label: string; value: number; min?: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  const isValid = (text: string) => {
    if (text.trim() === '') return false
    const next = Number(text)
    return Number.isFinite(next) && (min === undefined || next >= min)
  }
  const change = (text: string) => {
    setDraft(text)
    if (isValid(text)) onCommit(Number(text))
  }
  const blur = () => {
    if (!isValid(draft)) setDraft(String(value))
  }
  return <label>{label}<input aria-label={label} type="number" min={min} step="any" value={draft} onChange={(event) => change(event.target.value)} onBlur={blur} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
}
