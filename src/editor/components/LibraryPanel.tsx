import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { FurnitureUnit } from '../../domain/types'
import { CustomTemplateError, type CustomTemplate, type CustomTemplateRepository } from '../../templates/CustomTemplateRepository'
import { validateTemplateName } from '../../templates/customTemplates'
import { createIndexedDbRepository } from '../../templates/indexedDbRepository'
import { useEditorStore } from '../store'
import { ObjectTree } from './ObjectTree'
import { SaveTemplateDialog, TemplateDialog } from './SaveTemplateDialog'
import { TemplateMenu } from './TemplateMenu'

interface LibraryPanelProps {
  saveRequest?: FurnitureUnit | null
  onCloseSave?: () => void
  repository?: CustomTemplateRepository
}

type TemplateAction = { kind: 'save'; unit: FurnitureUnit; name: string }
  | { kind: 'rename'; template: CustomTemplate; name: string }
  | { kind: 'delete'; template: CustomTemplate }

type CatalogResult = { version: number; repository: CustomTemplateRepository } & (
  { templates: readonly CustomTemplate[] } | { error: string }
)

type Feedback = { kind: 'error'; message: string; retry: TemplateAction }
  | { kind: 'success'; message: string; focusCatalog?: boolean }

const defaultRepository = createIndexedDbRepository()
const savedMessage = {
  save: 'Шаблон збережено.',
  rename: 'Шаблон перейменовано.',
  delete: 'Шаблон видалено з бібліотеки.',
}

function templateError(error: unknown) {
  return error instanceof Error ? error.message : new CustomTemplateError('storage').message
}

export function LibraryPanel({ saveRequest, onCloseSave, repository = defaultRepository }: LibraryPanelProps = {}) {
  const addUnit = useEditorStore((state) => state.addUnit)
  const addCustomTemplate = useEditorStore((state) => state.addCustomTemplate)
  const saveUnitAsTemplate = useEditorStore((state) => state.saveUnitAsTemplate)
  const addBoard = useEditorStore((state) => state.addBoard)
  const addShelf = useEditorStore((state) => state.addShelf)
  const [version, refresh] = useState(0)
  const [result, setResult] = useState<CatalogResult | null>(null)
  const [action, setAction] = useState<TemplateAction | null>(null)
  const [pending, setPending] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const write = useRef<symbol | null>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const catalogId = useId()

  useEffect(() => {
    let active = true
    void repository.list().then(
      (templates) => { if (active) setResult({ version, repository, templates }) },
      (error: unknown) => { if (active) setResult({ version, repository, error: templateError(error) }) },
    )
    return () => { active = false }
  }, [repository, version])

  useLayoutEffect(() => () => { write.current = null }, [])

  useLayoutEffect(() => {
    if (feedback?.kind === 'error') retryButton.current?.focus()
    if (feedback?.kind === 'success' && feedback.focusCatalog) heading.current?.focus()
  }, [feedback])

  const catalog = result?.version === version && result.repository === repository ? result : null
  const templates = catalog && 'templates' in catalog ? catalog.templates : null
  const catalogError = catalog && 'error' in catalog ? catalog.error : null
  const currentAction = saveRequest ? { kind: 'save' as const, unit: saveRequest, name: '' } : action

  const startAction = (nextAction: TemplateAction) => {
    setFeedback(null)
    setNameError(null)
    setAction(nextAction)
  }

  const closeAction = () => {
    if (saveRequest) onCloseSave?.()
    setAction(null)
    setNameError(null)
  }

  const commitAction = async (submitted: TemplateAction) => {
    if (write.current) return
    const token = Symbol()
    write.current = token
    setNameError(null)
    setPending(true)
    try {
      if (submitted.kind === 'delete') {
        await repository.delete(submitted.template.id)
      } else {
        const { name } = validateTemplateName(submitted.name)
        if (submitted.kind === 'save') await saveUnitAsTemplate(submitted.unit, name, repository)
        else await repository.rename(submitted.template.id, name)
      }
      if (write.current !== token) return
      closeAction()
      setFeedback({ kind: 'success', message: savedMessage[submitted.kind], focusCatalog: submitted.kind !== 'save' })
      refresh((current) => current + 1)
    } catch (error) {
      if (write.current !== token) return
      if (submitted.kind !== 'delete' && error instanceof CustomTemplateError
        && ['invalid-name', 'duplicate-name', 'built-in'].includes(error.code)) {
        setNameError(error.message)
      } else {
        closeAction()
        setFeedback({ kind: 'error', message: templateError(error), retry: submitted })
      }
    } finally {
      if (write.current === token) {
        write.current = null
        setPending(false)
      }
    }
  }

  const [size, setSize] = useState({ width: 800, height: 900, depth: 420 })
  const changeSize = (key: keyof typeof size, value: string) => {
    const number = Number(value)
    if (Number.isFinite(number) && number > 0) setSize((current) => ({ ...current, [key]: number }))
  }
  return (
    <aside className="panel library">
      <h2>Бібліотека</h2>
      <h3 className="eyebrow">Вбудовані шаблони</h3>
      <button className="asset-card" onClick={() => addUnit('cabinet', size)} aria-label="Створити тумбочку">
        <span className="asset-icon cabinet-icon" />
        <span><strong>Тумбочка</strong><small>800 × 900 × 420 мм</small></span>
      </button>
      <div className="template-size" aria-label="Габарити тумбочки">
        <label>Ш<input aria-label="Ширина тумбочки, мм" type="number" min="37" value={size.width} onChange={(event) => changeSize('width', event.target.value)} /></label>
        <label>В<input aria-label="Висота тумбочки, мм" type="number" min="37" value={size.height} onChange={(event) => changeSize('height', event.target.value)} /></label>
        <label>Г<input aria-label="Глибина тумбочки, мм" type="number" min="19" value={size.depth} onChange={(event) => changeSize('depth', event.target.value)} /></label>
      </div>
      <section aria-labelledby={catalogId} className="template-catalog">
        <h3 id={catalogId} ref={heading} tabIndex={-1} className="eyebrow">Користувацькі шаблони</h3>
        {feedback?.kind === 'success' && <p className="template-success" role="status">{feedback.message}</p>}
        {feedback?.kind === 'error' ? (
          <div className="template-feedback">
            <p className="template-error" role="alert">{feedback.message}</p>
            <button ref={retryButton} type="button" className="button secondary" onClick={() => setAction(feedback.retry)}>
              Повторити дію
            </button>
          </div>
        ) : catalogError && (
          <div className="template-feedback">
            <p className="template-error" role="alert">{catalogError}</p>
            <button type="button" className="button secondary" onClick={() => {
              heading.current?.focus()
              refresh((current) => current + 1)
            }}>
              Оновити список
            </button>
          </div>
        )}
        {!catalog && <p className="template-muted" role="status">Завантаження шаблонів…</p>}
        {templates?.length === 0 && <p className="template-muted">Користувацьких шаблонів ще немає.</p>}
        {templates && templates.length > 0 && (
          <ul className="custom-templates">
            {templates.map((template) => (
              <li key={template.id}>
                <button type="button" className="asset-card custom-template-card" aria-label={`Додати шаблон «${template.name}»`}
                  onClick={() => addCustomTemplate(template)}>
                  <span className="asset-icon cabinet-icon" aria-hidden="true" />
                  <strong>{template.name}</strong>
                </button>
                <TemplateMenu name={template.name}
                  onRename={() => startAction({ kind: 'rename', template, name: template.name })}
                  onDelete={() => startAction({ kind: 'delete', template })} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <h3 className="eyebrow">Деталі</h3>
      <button className="asset-card" onClick={addBoard} aria-label="Додати дошку">
        <span className="asset-icon board-icon" />
        <span><strong>Дошка</strong><small>Вільна прямокутна деталь</small></span>
      </button>
      <button className="button secondary wide" onClick={addShelf}>Додати полицю</button>
      <ObjectTree />
      {currentAction?.kind === 'delete' && (
        <TemplateDialog title="Видалити шаблон" pending={pending} onClose={closeAction}>
          {(descriptionId) => (
            <form aria-busy={pending} onSubmit={(event) => {
              event.preventDefault()
              void commitAction(currentAction)
            }}>
              <div className="template-dialog-body">
                <p id={descriptionId}>Видалити «{currentAction.template.name}» з бібліотеки шаблонів?</p>
              </div>
              <footer className="dialog-foot">
                <button type="button" className="button secondary" data-initial-focus disabled={pending} onClick={closeAction}>
                  Скасувати
                </button>
                <button type="submit" className="button danger" disabled={pending}>
                  {pending ? 'Видалення…' : 'Видалити шаблон'}
                </button>
              </footer>
            </form>
          )}
        </TemplateDialog>
      )}
      {currentAction && currentAction.kind !== 'delete' && (
        <SaveTemplateDialog kind={currentAction.kind} sourceName={currentAction.kind === 'save' ? currentAction.unit.name : currentAction.template.name}
          initialName={currentAction.name} error={nameError} pending={pending} onClose={closeAction}
          onSubmit={(name) => void commitAction({ ...currentAction, name })} />
      )}
    </aside>
  )
}
