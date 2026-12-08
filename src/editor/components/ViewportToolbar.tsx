import { useEffect } from 'react'
import { isEditableKeyTarget } from '../keyboard'
import { useEditorStore } from '../store'
import { GRID_STEP } from '../../geometry/snapping'

export type TransformMode = 'move' | 'resize' | 'rotate'
type SelectionScope = 'part' | 'unit'

interface ViewportToolbarProps {
  mode: TransformMode
  onModeChange: (mode: TransformMode) => void
  scope: SelectionScope
  onScopeChange: (scope: SelectionScope) => void
}

export function ViewportToolbar({ mode, onModeChange, scope, onScopeChange }: ViewportToolbarProps) {
  const faceSnap = useEditorStore((state) => state.faceSnap)
  const setFaceSnap = useEditorStore((state) => state.setFaceSnap)
  useEffect(() => {
    const switchMode = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'w' && key !== 'r' && key !== 'e') return
      if (isEditableKeyTarget(event)) return
      event.preventDefault()
      onModeChange(key === 'w' ? 'move' : key === 'r' ? 'resize' : 'rotate')
    }
    window.addEventListener('keydown', switchMode)
    return () => window.removeEventListener('keydown', switchMode)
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
        <button type="button" aria-pressed={mode === 'resize'} aria-keyshortcuts="R" title="Розмір (R)"
          onClick={() => onModeChange('resize')}>Розмір</button>
        <button type="button" aria-pressed={mode === 'rotate'} aria-keyshortcuts="E" title="Обертання (E)"
          onClick={() => onModeChange('rotate')}>Обертання</button>
      </div>
      <div className="scene-selection" role="group" aria-label="Прив’язка">
        <span className="viewport-step">Крок {GRID_STEP} мм</span>
        <button type="button" aria-pressed={faceSnap} onClick={() => setFaceSnap(!faceSnap)}>Прив’язка граней</button>
      </div>
    </div>
  )
}
