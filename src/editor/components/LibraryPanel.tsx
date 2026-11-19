import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { builtInTemplates } from '../../domain/templates/registry'
import type { Axis, FurnitureUnit } from '../../domain/types'
import { CustomTemplateError, type CustomTemplate, type CustomTemplateRepository } from '../../templates/CustomTemplateRepository'
import { normalizeTemplateName, validateTemplateName } from '../../templates/customTemplates'
import { createIndexedDbRepository } from '../../templates/indexedDbRepository'
import { useEditorStore } from '../store'
import { ObjectTree } from './ObjectTree'
import { SaveTemplateDialog, TemplateDialog } from './SaveTemplateDialog'
import { TemplateMenu } from './TemplateMenu'

interface LibraryPanelProps {
  saveRequest?: FurnitureUnit | null
  saveOpener?: HTMLButtonElement
  onCloseSave?: () => void
  repository?: CustomTemplateRepository
}

type DialogAction = { kind: 'save'; unit: FurnitureUnit; name: string; opener?: HTMLButtonElement }
  | { kind: 'rename'; template: CustomTemplate; name: string }
  | { kind: 'delete'; template: CustomTemplate }

type TemplateAction = DialogAction | { kind: 'insert'; template: CustomTemplate }

type CatalogResult = { version: number; repository: CustomTemplateRepository } & (
  { templates: readonly CustomTemplate[] } | { error: string }
)

type Feedback = { kind: 'error'; message: string; retry: TemplateAction }
  | { kind: 'success'; message: string; opener?: HTMLButtonElement; savedTemplateId?: string }
  | { kind: 'notice'; message: string }

const defaultRepository = createIndexedDbRepository()
const savedMessage = {
  save: 'Шаблон збережено.',
  rename: 'Шаблон перейменовано.',
  delete: 'Шаблон видалено з бібліотеки.',
}

function templateError(error: unknown) {
  return error instanceof Error ? error.message : new CustomTemplateError('storage').message
}

function committedProject() {
  const { project, preview } = useEditorStore.getState()
  return preview?.project ?? project
}

const builtInCards = builtInTemplates.map((template) => ({
  template,
  nameKey: normalizeTemplateName(template.name).nameKey,
}))

const builtInPresentation: Partial<Record<string, { icon: string; action: string; axes: readonly Axis[] }>> = {
  cabinet: { icon: 'cabinet-icon', action: 'Створити тумбочку', axes: ['x', 'y', 'z'] },
  'corner-bench': { icon: 'corner-bench-icon', action: 'Створити кутову лавку', axes: ['z', 'x', 'y'] },
}

export function LibraryPanel({ saveRequest, saveOpener, onCloseSave, repository = defaultRepository }: LibraryPanelProps = {}) {
  const addUnit = useEditorStore((state) => state.addUnit)
  const addCustomTemplate = useEditorStore((state) => state.addCustomTemplate)
  const saveUnitAsTemplate = useEditorStore((state) => state.saveUnitAsTemplate)
  const addBoard = useEditorStore((state) => state.addBoard)
  const addShelf = useEditorStore((state) => state.addShelf)
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<CatalogResult | null>(null)
  const [action, setAction] = useState<DialogAction | null>(null)
  const [pending, setPending] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [query, setQuery] = useState('')
  const latestRead = useRef(0)
  const write = useRef<symbol | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const savedTemplateButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const templateList = useRef<HTMLUListElement>(null)
  const focusedRowControl = useRef<HTMLElement | null>(null)
  const catalogId = useId()
  const searchId = useId()
  const refresh = useCallback(() => setVersion(++latestRead.current), [])

  useEffect(() => {
    let active = true
    const applyResult = (next: CatalogResult) => {
      if (!active || latestRead.current !== version) return
      const focused = document.activeElement
      focusedRowControl.current = focused instanceof HTMLElement && templateList.current?.contains(focused) ? focused : null
      setResult(next)
    }
    void repository.list().then(
      (templates) => applyResult({ version, repository, templates }),
      (error: unknown) => applyResult({ version, repository, error: templateError(error) }),
    )
    return () => { active = false }
  }, [repository, version])

  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  useLayoutEffect(() => () => { write.current = null }, [])

  useLayoutEffect(() => {
    const focused = focusedRowControl.current
    focusedRowControl.current = null
    if (focused && !focused.isConnected && document.activeElement === document.body) search.current?.focus()
  }, [result])

  const currentAction = saveRequest ? { kind: 'save' as const, unit: saveRequest, name: '', opener: saveOpener } : action
  const dialogOpen = currentAction !== null
  const wasDialogOpen = useRef(false)
  useLayoutEffect(() => {
    if (wasDialogOpen.current && !dialogOpen && document.activeElement === document.body) search.current?.focus()
    wasDialogOpen.current = dialogOpen
  }, [dialogOpen])

  useLayoutEffect(() => {
    if (feedback?.kind === 'error') retryButton.current?.focus()
    if (feedback?.kind === 'notice') heading.current?.focus()
    if (feedback?.kind === 'success') {
      if (feedback.opener?.isConnected) feedback.opener.focus()
      else heading.current?.focus()
    }
  }, [feedback])

  const catalog = result?.repository === repository ? result : null

  useLayoutEffect(() => {
    if (feedback?.kind === 'success' && feedback.savedTemplateId && !feedback.opener?.isConnected
      && catalog?.version === version && document.activeElement === heading.current) {
      (savedTemplateButton.current ?? search.current)?.focus()
    }
  }, [catalog, feedback, version])

  const templates = catalog && 'templates' in catalog ? catalog.templates : null
  const catalogError = catalog && 'error' in catalog ? catalog.error : null
  const queryKey = normalizeTemplateName(query).nameKey
  const matchesBuiltIn = builtInCards.some(({ nameKey }) => nameKey.includes(queryKey))
  const visibleTemplates = templates?.filter(({ name }) => normalizeTemplateName(name).nameKey.includes(queryKey))
  const noMatches = queryKey && !matchesBuiltIn && catalog?.version === version && visibleTemplates?.length === 0

  const clearSearch = () => {
    setQuery('')
    search.current?.focus()
  }

  const startAction = (nextAction: DialogAction) => {
    if (write.current) return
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
      if (submitted.kind === 'insert') {
        const targetProject = committedProject()
        const latest = await repository.list()
        if (write.current !== token) return
        const template = latest.find(({ id }) => id === submitted.template.id)
        if (!template) throw new CustomTemplateError('not-found')
        if (template.name !== submitted.template.name) throw new CustomTemplateError('stale')
        if (targetProject !== committedProject()) {
          setFeedback({ kind: 'notice', message: 'Проєкт змінився. Додайте шаблон ще раз.' })
          return
        }
        addCustomTemplate(template)
        if (document.activeElement === retryButton.current) heading.current?.focus()
        setFeedback(null)
        return
      }
      let savedTemplateId: string | undefined
      if (submitted.kind === 'delete') {
        await repository.delete(submitted.template.id, submitted.template.name)
      } else {
        const { name } = validateTemplateName(submitted.name)
        if (submitted.kind === 'save') savedTemplateId = (await saveUnitAsTemplate(submitted.unit, name, repository)).id
        else await repository.rename(submitted.template.id, name, submitted.template.name)
      }
      if (write.current !== token) return
      closeAction()
      setFeedback({
        kind: 'success',
        message: savedMessage[submitted.kind],
        opener: submitted.kind === 'save' ? submitted.opener : undefined,
        savedTemplateId,
      })
      refresh()
    } catch (error) {
      if (write.current !== token) return
      if (submitted.kind !== 'save' && error instanceof CustomTemplateError
        && (error.code === 'not-found' || error.code === 'stale')) {
        if (submitted.kind !== 'insert') closeAction()
        const templateId = submitted.template.id
        setResult((previous) => previous?.repository === repository && 'templates' in previous
          ? { ...previous, templates: previous.templates.filter(({ id }) => id !== templateId) }
          : previous)
        setFeedback({ kind: 'notice', message: error.code === 'not-found'
          ? 'Шаблон більше не доступний у бібліотеці.' : error.message })
        refresh()
      } else if ((submitted.kind === 'save' || submitted.kind === 'rename') && error instanceof CustomTemplateError
        && ['invalid-name', 'duplicate-name', 'built-in'].includes(error.code)) {
        setNameError(error.message)
      } else {
        if (submitted.kind !== 'insert') closeAction()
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
      <div className="template-search">
        <label htmlFor={searchId}>Пошук шаблонів</label>
        <div>
          <input ref={search} id={searchId} type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !query) return
              event.preventDefault()
              event.stopPropagation()
              clearSearch()
            }} />
          {query && <button type="button" aria-label="Очистити пошук шаблонів" onClick={clearSearch}>×</button>}
        </div>
      </div>
      <div hidden={!matchesBuiltIn}>
        <h3 className="eyebrow">Вбудовані шаблони</h3>
        {builtInCards.map(({ template, nameKey }) => {
          const { id, name, defaultParams, resizeParams } = template
          const isCabinet = id === 'cabinet'
          const { icon, action, axes } = builtInPresentation[id] ?? {
            icon: 'board-icon', action: `Додати шаблон «${name}»`, axes: ['x', 'y', 'z'] as const,
          }
          const dimensions = axes.map((axis) => defaultParams[resizeParams[axis]]).join(' × ')
          const dimensionsId = `${searchId}-${id}-dimensions`
          return (
            <div key={id} hidden={!nameKey.includes(queryKey)}>
              <button type="button" className="asset-card" aria-label={action} aria-describedby={dimensionsId}
                onClick={() => addUnit(id, isCabinet ? size : defaultParams)}>
                <span className={`asset-icon ${icon}`} aria-hidden="true" />
                <span><strong>{name}</strong><small id={dimensionsId}>{dimensions} мм</small></span>
              </button>
              {isCabinet && <div className="template-size" aria-label="Габарити тумбочки">
                <label>Ш<input aria-label="Ширина тумбочки, мм" type="number" min="37" value={size.width} onChange={(event) => changeSize('width', event.target.value)} /></label>
                <label>В<input aria-label="Висота тумбочки, мм" type="number" min="37" value={size.height} onChange={(event) => changeSize('height', event.target.value)} /></label>
                <label>Г<input aria-label="Глибина тумбочки, мм" type="number" min="19" value={size.depth} onChange={(event) => changeSize('depth', event.target.value)} /></label>
              </div>}
            </div>
          )
        })}
      </div>
      <section aria-labelledby={catalogId} className="template-catalog">
        <h3 id={catalogId} ref={heading} tabIndex={-1} className="eyebrow">Користувацькі шаблони</h3>
        {feedback?.kind === 'success' && <p className="template-success" role="status">{feedback.message}</p>}
        {feedback?.kind === 'notice' && (
          <div className="template-feedback">
            <p className="template-muted" role="status">{feedback.message}</p>
            <button type="button" className="button secondary" onClick={() => {
              heading.current?.focus()
              setFeedback(null)
            }}>Закрити повідомлення</button>
          </div>
        )}
        {feedback?.kind === 'error' ? (
          <div className="template-feedback">
            <p className="template-error" role="alert">{feedback.message}</p>
            <button ref={retryButton} type="button" className="button secondary" onClick={() => {
              if (feedback.retry.kind === 'insert') void commitAction(feedback.retry)
              else if (!write.current) setAction(feedback.retry)
            }}>
              Повторити дію
            </button>
          </div>
        ) : catalogError && (
          <div className="template-feedback">
            <p className="template-error" role="alert">{catalogError}</p>
            <button type="button" className="button secondary" onClick={() => {
              heading.current?.focus()
              refresh()
            }}>
              Оновити список
            </button>
          </div>
        )}
        {!catalog && <p className="template-muted" role="status">Завантаження шаблонів…</p>}
        {templates?.length === 0 && !queryKey && <p className="template-muted">Користувацьких шаблонів ще немає.</p>}
        {noMatches && <p className="template-muted" role="status">За цим запитом шаблонів не знайдено.</p>}
        {visibleTemplates && visibleTemplates.length > 0 && (
          <ul className="custom-templates" ref={templateList}>
            {visibleTemplates.map((template) => (
              <li key={template.id}>
                <button type="button" className="asset-card custom-template-card" aria-label={`Додати шаблон «${template.name}»`}
                  ref={feedback?.kind === 'success' && feedback.savedTemplateId === template.id ? savedTemplateButton : undefined}
                  aria-disabled={pending} onClick={() => void commitAction({ kind: 'insert', template })}>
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
