import { useId, useRef, useState } from 'react'

interface TemplateMenuProps {
  name: string
  onRename: () => void
  onDelete: () => void
}

export function TemplateMenu({ name, onRename, onDelete }: TemplateMenuProps) {
  const [expanded, setExpanded] = useState(false)
  const actionsId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const closeMenu = () => {
    setExpanded(false)
    trigger.current?.focus()
  }

  return (
    <div className="template-menu" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
    }} onKeyDown={(event) => {
      if (expanded && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeMenu()
      }
    }}>
      <button type="button" ref={trigger} className="template-menu-trigger" aria-label={`Дії шаблону «${name}»`}
        aria-expanded={expanded} aria-controls={actionsId} onClick={() => setExpanded(!expanded)}>⋯</button>
      <div id={actionsId} className="template-menu-actions" hidden={!expanded}>
        <button type="button" onClick={() => { closeMenu(); onRename() }}>Перейменувати</button>
        <button type="button" onClick={() => { closeMenu(); onDelete() }}>Видалити шаблон</button>
      </div>
    </div>
  )
}
