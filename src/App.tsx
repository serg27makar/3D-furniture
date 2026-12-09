import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent } from 'react'
import { LibraryPanel } from './editor/components/LibraryPanel'
import { PropertiesPanel } from './editor/components/PropertiesPanel'
import { PartsListDialog } from './editor/components/PartsListDialog'
import { isEditableKeyTarget } from './editor/keyboard'
import { useEditorStore } from './editor/store'
import { parseProjectV2 } from './persistence/projectFile'
import { exportProjectArchive, parseProjectArchive, validateProjectImages } from './persistence/projectArchive'
import type { FurnitureUnit } from './domain/types'

const EditorCanvas = lazy(() => import('./scene/EditorCanvas').then(({ EditorCanvas }) => ({ default: EditorCanvas })))

function prepareHistoryPress(event: PointerEvent<HTMLButtonElement>) {
  if (!event.isPrimary || event.button !== 0) return
  const { disabled, ownerDocument } = event.currentTarget
  const focused = ownerDocument.activeElement
  const editingNumber = focused instanceof HTMLInputElement && focused.inputMode === 'decimal'
  if (!disabled && !editingNumber) return

  // A pointer press must not blur the input. The native click still completes the action.
  event.preventDefault()
  if (!disabled) useEditorStore.getState().discardNumericDrafts()
}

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
  const [saveTemplate, setSaveTemplate] = useState<{ unit: FurnitureUnit; opener: HTMLButtonElement } | null>(null)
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
    try {
      const current = useEditorStore.getState()
      const committed = current.preview?.project ?? current.project
      const archive = exportProjectArchive(committed)
      const blob = new Blob([archive as BlobPart], { type: 'application/zip' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `${committed.name || 'furniture-project'}.zip`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не вдалося зберегти проєкт')
    }
  }
  const openFile = async (file?: File) => {
    if (!file) return
    try {
      const result = file.name.toLowerCase().endsWith('.json')
        ? parseProjectV2(await file.text())
        : parseProjectArchive(new Uint8Array(await file.arrayBuffer()))
      if (result.ok) {
        await validateProjectImages(result.project)
        replaceProject(result.project)
      }
      else setError(result.message)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не вдалося прочитати файл проєкту')
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="logo">F</span><div><strong>Furniture Studio</strong><small>{project.name}</small></div></div>
        <div className="top-actions">
          <input ref={fileInput} className="sr-only" type="file" accept=".zip,.json,application/zip,application/json" onChange={(event) => void openFile(event.target.files?.[0])} />
          <button type="button" className="button ghost" disabled={history.undoStack.length === 0}
            onPointerDown={prepareHistoryPress} onClick={undo}
            aria-keyshortcuts="Control+Z Meta+Z">Скасувати</button>
          <button type="button" className="button ghost" disabled={history.redoStack.length === 0}
            onPointerDown={prepareHistoryPress} onClick={redo}
            aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">Повторити</button>
          <button className="button ghost" onClick={newProject}>Новий проєкт</button>
          <button className="button ghost" onClick={() => fileInput.current?.click()}>Відкрити</button>
          <button className="button ghost" onClick={save}>Зберегти</button>
          <button className="button" onClick={() => setPartsOpen(true)}>Специфікація</button>
        </div>
      </header>
      <div className="status-row">{error && <div className="error-banner" role="alert">{error}<button onClick={() => setError(null)}>×</button></div>}</div>
      <main className="workspace">
        <LibraryPanel saveRequest={saveTemplate?.unit} saveOpener={saveTemplate?.opener} onCloseSave={() => setSaveTemplate(null)} />
        <Suspense fallback={<div className="scene scene-loading" role="status">Завантаження 3D-сцени…</div>}>
          <EditorCanvas />
        </Suspense>
        <PropertiesPanel onSaveTemplate={(unit, opener) => setSaveTemplate({ unit, opener })} />
      </main>
      <PartsListDialog open={partsOpen} onClose={() => setPartsOpen(false)} />
    </div>
  )
}
