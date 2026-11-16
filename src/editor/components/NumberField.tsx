import { useState } from 'react'

export function NumberField({ label, value, min, onCommit }: { label: string; value: number; min?: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  const commit = () => {
    const next = Number(draft)
    if (Number.isFinite(next) && (min === undefined || next >= min)) onCommit(next)
    else setDraft(String(value))
  }
  return <label>{label}<input aria-label={label} type="number" min={min} step="any" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
}
