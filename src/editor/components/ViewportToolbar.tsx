import { useEffect } from 'react'

export type TransformMode = 'move' | 'resize'
type SelectionScope = 'part' | 'unit'

interface ViewportToolbarProps {
  mode: TransformMode
  onModeChange: (mode: TransformMode) => void
  scope: SelectionScope
  onScopeChange: (scope: SelectionScope) => void
}

export function ViewportToolbar({ mode, onModeChange, scope, onScopeChange }: ViewportToolbarProps) {
  useEffect(() => {
    const switchToMove = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
        || event.key.toLowerCase() !== 'w') return
      const target = event.composedPath()[0]
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      event.preventDefault()
      onModeChange('move')
    }
    window.addEventListener('keydown', switchToMove)
    return () => window.removeEventListener('keydown', switchToMove)
  }, [onModeChange])

  return (
    <div className="viewport-toolbar">
      <div className="scene-selection" role="group" aria-label="Вибір на сцені">
        <button type="button" aria-pressed={scope === 'unit'} onClick={() => onScopeChange('unit')}>Одиниця</button>
        <button type="button" aria-pressed={scope === 'part'} onClick={() => onScopeChange('part')}>Деталь</button>
      </div>
      <div className="scene-selection" role="group" aria-label="Інструмент перетворення">
        <button type="button" aria-pressed={mode === 'move'} aria-keyshortcuts="W" title="Переміщення (W)"
          onClick={() => onModeChange('move')}>Переміщення</button>
        <button type="button" aria-pressed={mode === 'resize'} onClick={() => onModeChange('resize')}>Розмір</button>
      </div>
      <span className="viewport-step">Крок 10 мм</span>
    </div>
  )
}
