import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface TemplateDialogProps {
  title: string
  pending: boolean
  onClose: () => void
  children: (descriptionId: string) => ReactNode
}

export function TemplateDialog({ title, pending, onClose, children }: TemplateDialogProps) {
  const headingId = useId()
  const descriptionId = useId()
  const ref = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={ref} className="template-dialog" aria-labelledby={headingId} aria-describedby={descriptionId}
      onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => {
        event.preventDefault()
        if (!pending) onClose()
      }}>
      <header className="dialog-head"><h2 id={headingId}>{title}</h2></header>
      {children(descriptionId)}
    </dialog>
  )
}

interface SaveTemplateDialogProps {
  kind: 'save' | 'rename'
  sourceName: string
  initialName: string
  error: string | null
  pending: boolean
  onSubmit: (name: string) => void
  onClose: () => void
}

export function SaveTemplateDialog({ kind, sourceName, initialName, error, pending, onSubmit, onClose }: SaveTemplateDialogProps) {
  const [name, setName] = useState(initialName)
  const [editedSinceError, setEditedSinceError] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const errorId = useId()
  const save = kind === 'save'
  const visibleError = editedSinceError ? null : error

  useLayoutEffect(() => {
    if (visibleError) inputRef.current?.focus()
  }, [visibleError])

  return (
    <TemplateDialog title={save ? 'Зберегти шаблон' : 'Перейменувати шаблон'} pending={pending} onClose={onClose}>
      {(descriptionId) => (
        <form aria-busy={pending} onSubmit={(event) => {
          event.preventDefault()
          setEditedSinceError(false)
          onSubmit(name)
        }}>
          <div className="template-dialog-body">
            <p id={descriptionId}>{save ? 'Меблева одиниця' : 'Поточна назва'} — {sourceName}</p>
            <label>Назва шаблону
              <input ref={inputRef} data-initial-focus value={name} readOnly={pending} autoComplete="off"
                aria-invalid={Boolean(visibleError)} aria-describedby={visibleError ? errorId : undefined}
                onChange={(event) => { setName(event.target.value); setEditedSinceError(true) }} />
            </label>
            {visibleError && <p id={errorId} className="template-error" role="alert">{visibleError}</p>}
          </div>
          <footer className="dialog-foot">
            <button type="button" className="button secondary" disabled={pending} onClick={onClose}>Скасувати</button>
            <button type="submit" className="button" disabled={pending}>
              {pending ? 'Збереження…' : save ? 'Зберегти шаблон' : 'Перейменувати'}
            </button>
          </footer>
        </form>
      )}
    </TemplateDialog>
  )
}
