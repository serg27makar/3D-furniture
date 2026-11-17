import { useEffect, useRef, useState } from 'react'
import { EditorCanvas } from './scene/EditorCanvas'
import { LibraryPanel } from './editor/components/LibraryPanel'
import { PropertiesPanel } from './editor/components/PropertiesPanel'
import { PartsListDialog } from './editor/components/PartsListDialog'
import { isEditableKeyTarget } from './editor/keyboard'
import { useEditorStore } from './editor/store'
import { parseProjectV2, serializeProject } from './persistence/projectFile'

export default function App() {
  const project = useEditorStore((state) => state.project)
  const replaceProject = useEditorStore((state) => state.replaceProject)
  const error = useEditorStore((state) => state.error)
  const setError = useEditorStore((state) => state.setError)
  const newProject = useEditorStore((state) => state.newProject)
  const history = useEditorStore((state) => state.history)
  const undo = useEditorStore((state) => state.undo)
  const redo = useEditorStore((state) => state.redo)
  const [partsOpen, setPartsOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onHistoryShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)
        || event.key.toLowerCase() !== 'z' || isEditableKeyTarget(event)) return
      const { history, undo, redo } = useEditorStore.getState()
      const entries = event.shiftKey ? history.redoStack : history.undoStack
      if (entries.length === 0) return
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onHistoryShortcut)
    return () => window.removeEventListener('keydown', onHistoryShortcut)
  }, [])

  const save = () => {
    const current = useEditorStore.getState()
    const committed = current.preview?.project ?? current.project
    const blob = new Blob([serializeProject(committed)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${committed.name || 'furniture-project'}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  }
  const openFile = async (file?: File) => {
    if (!file) return
    const result = parseProjectV2(await file.text())
    if (result.ok) replaceProject(result.project)
    else setError(result.message)
  }
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="logo">F</span><div><strong>Furniture Studio</strong><small>{project.name}</small></div></div>
        <div className="top-actions">
          <input ref={fileInput} className="sr-only" type="file" accept="application/json" onChange={(event) => void openFile(event.target.files?.[0])} />
          <button type="button" className="button ghost" disabled={history.undoStack.length === 0} onClick={undo}
            aria-keyshortcuts="Control+Z Meta+Z">Скасувати</button>
          <button type="button" className="button ghost" disabled={history.redoStack.length === 0} onClick={redo}
            aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">Повторити</button>
          <button className="button ghost" onClick={newProject}>Новий проєкт</button>
          <button className="button ghost" onClick={() => fileInput.current?.click()}>Відкрити</button>
          <button className="button ghost" onClick={save}>Зберегти</button>
          <button className="button" onClick={() => setPartsOpen(true)}>Специфікація</button>
        </div>
      </header>
      <div className="status-row">{error && <div className="error-banner" role="alert">{error}<button onClick={() => setError(null)}>×</button></div>}</div>
      <main className="workspace"><LibraryPanel /><EditorCanvas /><PropertiesPanel /></main>
      <PartsListDialog open={partsOpen} onClose={() => setPartsOpen(false)} />
    </div>
  )
}
