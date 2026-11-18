import { IDBFactory } from 'fake-indexeddb'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { createCustomTemplateSnapshot } from '../../templates/customTemplates'
import { CustomTemplateError, type CustomTemplate, type CustomTemplateRepository } from '../../templates/CustomTemplateRepository'
import { createIndexedDbRepository } from '../../templates/indexedDbRepository'
import { useEditorStore } from '../store'
import { LibraryPanel } from './LibraryPanel'

vi.mock('../../scene/EditorCanvas', () => ({ EditorCanvas: () => <div aria-label="3D-сцена" /> }))

// JSDOM exposes the element without the modal methods. Chromium covers native focus and Escape.
Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
  close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
})

const cabinet = () => useEditorStore.getState().project.units[0]
const addTemplate = (name: string) => screen.getByRole('button', { name: `Додати шаблон «${name}»` })
const catalog = () => within(screen.getByRole('region', { name: 'Користувацькі шаблони' }))
const saveAction = () => screen.getByRole('button', { name: 'Зберегти як шаблон' })

describe('custom template library', () => {
  beforeEach(() => {
    useEditorStore.getState().newProject()
    vi.stubGlobal('indexedDB', new IDBFactory())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('searches both template sections by normalized name and clears without changing the project', async () => {
    const user = userEvent.setup()
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    await createIndexedDbRepository().saveSnapshot('Синій комод', cabinet())
    const before = useEditorStore.getState()
    render(<App />)
    const builtIn = screen.getByRole('button', { name: 'Створити тумбочку' })
    const customName = 'Додати шаблон «Синій комод»'
    await screen.findByRole('button', { name: customName })
    const query = screen.getByRole('searchbox', { name: 'Пошук шаблонів' })
    fireEvent.change(query, { target: { value: '  СИНІИ\u0306   КОМ ' } })
    expect(builtIn).not.toBeVisible()
    expect(screen.getByRole('button', { name: customName })).toBeVisible()
    fireEvent.change(query, { target: { value: ' ТУМБОЧ ' } })
    expect(builtIn).toBeVisible()
    expect(screen.queryByRole('button', { name: customName })).toBeNull()
    fireEvent.change(query, { target: { value: 'невідомий' } })
    expect(screen.getByText('За цим запитом шаблонів не знайдено.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Очистити пошук шаблонів' }))
    expect(query).toHaveValue('')
    expect(query).toHaveFocus()
    expect(builtIn).toBeVisible()
    expect(screen.getByRole('button', { name: customName })).toBeVisible()
    expect(useEditorStore.getState().project).toBe(before.project)
    expect(useEditorStore.getState().history).toBe(before.history)
  })

  it('revalidates a deleted definition before adding it and keeps existing units', async () => {
    const user = userEvent.setup()
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const repository = createIndexedDbRepository()
    const stale = await repository.saveSnapshot('Старий комод', cabinet())
    store.addCustomTemplate(stale)
    const before = useEditorStore.getState()
    render(<App />)
    const add = await screen.findByRole('button', { name: `Додати шаблон «${stale.name}»` })
    await repository.delete(stale.id)
    await user.click(add)
    await waitFor(() => expect(add).not.toBeInTheDocument())
    expect(catalog().getByText('Шаблон більше не доступний у бібліотеці.')).toBeVisible()
    expect(catalog().queryByRole('button', { name: 'Повторити дію' })).toBeNull()
    expect(useEditorStore.getState().project).toBe(before.project)
    expect(useEditorStore.getState().history).toBe(before.history)
  })

  it('saves the committed edited unit, preserves the built-in, and keeps instances after catalog changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    const store = useEditorStore.getState()
    expect(screen.queryByRole('button', { name: 'Зберегти як шаблон' })).toBeNull()
    const create = screen.getByRole('button', { name: 'Створити тумбочку' })
    await user.click(create)
    const source = cabinet()
    act(() => {
      store.selectPart(source.parts.find(({ role }) => role === 'back')!.id, source.id)
      store.deleteSelected()
      store.addShelf()
      store.setSelectedMaterial('plywood-18')
      store.updateSelected({ edgeBanding: { sides: ['maxV'], thickness: 2, includedInFinishedSize: false } })
      store.selectUnit(source.id)
      store.moveUnit(source.id, { x: 1300, y: 300, z: 50 })
    })
    const edited = cabinet()
    const beforeSave = useEditorStore.getState()
    await user.click(saveAction())
    const dialog = within(screen.getByRole('dialog', { name: 'Зберегти шаблон' }))
    const input = dialog.getByRole('textbox', { name: 'Назва шаблону' })
    const submit = dialog.getByRole('button', { name: 'Зберегти шаблон' })
    fireEvent.change(input, { target: { value: '   ' } })
    await user.click(submit)
    expect(dialog.getByRole('alert')).toHaveTextContent('Введіть назву шаблону')
    fireEvent.change(input, { target: { value: 'ТУМБОЧКА' } })
    await user.click(submit)
    expect(dialog.getByRole('alert')).toHaveTextContent('Вбудований шаблон')
    fireEvent.change(input, { target: { value: '  Робоча   шафа  ' } })
    fireEvent.submit(submit.closest('form')!)
    expect(dialog.queryByRole('alert')).toBeNull()
    const add = await screen.findByRole('button', { name: 'Додати шаблон «Робоча шафа»' })
    expect(useEditorStore.getState().history).toBe(beforeSave.history)
    expect(useEditorStore.getState().project).toBe(beforeSave.project)

    await user.click(create)
    expect(useEditorStore.getState().project.units[1].parts).toHaveLength(source.parts.length)
    await user.click(add)
    await waitFor(() => expect(useEditorStore.getState().project.units).toHaveLength(3))
    const beforeSecond = useEditorStore.getState()
    await user.click(add)
    await waitFor(() => expect(useEditorStore.getState().project.units).toHaveLength(4))
    const after = useEditorStore.getState()
    const [, , first, second] = after.project.units
    const { id, position, parts, params } = first
    expect(id).not.toBe(source.id)
    expect(second.id).not.toBe(id)
    expect(position).not.toEqual(edited.position)
    expect(second.position).not.toEqual(position)
    const withoutIds = (unitParts: typeof parts) => unitParts.map((part) => ({ ...part, id: undefined }))
    expect(withoutIds(parts)).toEqual(withoutIds(edited.parts))
    expect(params).toEqual(edited.params)
    expect(withoutIds(second.parts)).toEqual(withoutIds(parts))
    expect(parts.some((part) => second.parts.some(({ id: partId }) => partId === part.id))).toBe(false)
    expect(after.history.undoStack).toHaveLength(beforeSecond.history.undoStack.length + 1)

    await user.click(screen.getByRole('button', { name: 'Дії шаблону «Робоча шафа»' }))
    await user.click(screen.getByRole('button', { name: 'Перейменувати' }))
    const rename = within(screen.getByRole('dialog', { name: 'Перейменувати шаблон' }))
    fireEvent.change(rename.getByRole('textbox'), { target: { value: 'Шафа для майстерні' } })
    await user.click(rename.getByRole('button', { name: 'Перейменувати' }))
    await screen.findByRole('button', { name: 'Додати шаблон «Шафа для майстерні»' })
    expect(useEditorStore.getState().project).toBe(after.project)

    await user.click(screen.getByRole('button', { name: 'Дії шаблону «Шафа для майстерні»' }))
    await user.click(screen.getByRole('button', { name: 'Видалити шаблон' }))
    const confirmation = within(screen.getByRole('dialog', { name: 'Видалити шаблон' }))
    await user.click(confirmation.getByRole('button', { name: 'Видалити шаблон' }))
    await waitFor(() => expect(catalog().getByText('Користувацьких шаблонів ще немає.')).toBeVisible())
    expect(useEditorStore.getState().project).toBe(after.project)
    expect(useEditorStore.getState().history).toBe(after.history)
    act(() => store.undo())
    expect(useEditorStore.getState().project).toBe(beforeSecond.project)
    expect(catalog().queryByRole('button', { name: /Дії шаблону/ })).toBeNull()
  })

  it('rejects normalized duplicate names without replacing the original snapshot', async () => {
    const user = userEvent.setup()
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const repository = createIndexedDbRepository()
    const original = await repository.saveSnapshot('Робоча шафа', cabinet())
    store.resizeUnit(cabinet().id, { width: 923 })
    render(<App />)
    await screen.findByRole('button', { name: 'Додати шаблон «Робоча шафа»' })
    await user.click(saveAction())
    const dialog = within(screen.getByRole('dialog', { name: 'Зберегти шаблон' }))
    const name = dialog.getByRole('textbox')
    fireEvent.change(name, { target: { value: '  РОБОЧА   шафа ' } })
    await user.click(dialog.getByRole('button', { name: 'Зберегти шаблон' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('Шаблон із такою назвою вже існує')
    expect(await repository.list()).toEqual([original])
  })

  it('ignores a stale load when a new catalog read starts', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const stale = createCustomTemplateSnapshot('Застарілий', cabinet())
    const current = createCustomTemplateSnapshot('Актуальний', cabinet())
    let resolveOlder!: (templates: readonly CustomTemplate[]) => void
    let resolveNewer!: (templates: readonly CustomTemplate[]) => void
    const older = new Promise<readonly CustomTemplate[]>((resolve) => { resolveOlder = resolve })
    const newer = new Promise<readonly CustomTemplate[]>((resolve) => { resolveNewer = resolve })
    const repository: CustomTemplateRepository = {
      list: vi.fn().mockReturnValueOnce(older).mockReturnValueOnce(newer),
      saveSnapshot: vi.fn(), rename: vi.fn(), delete: vi.fn(),
    }
    const view = render(<StrictMode><LibraryPanel repository={repository} /></StrictMode>)
    expect(catalog().getByText('Завантаження шаблонів…')).toBeVisible()
    await act(async () => resolveNewer([current]))
    expect(addTemplate(current.name)).toBeVisible()
    await act(async () => resolveOlder([stale]))
    expect(addTemplate(current.name)).toBeVisible()
    expect(catalog().queryByText(stale.name)).toBeNull()
    view.unmount()
  })

  it('blocks duplicate submissions and retries the same snapshot after the project changes', async () => {
    const user = userEvent.setup()
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { width: 920 })
    const source = cabinet()
    render(<App />)
    await screen.findByText('Користувацьких шаблонів ще немає.')
    const backing = globalThis.indexedDB
    const open = vi.spyOn(backing, 'open').mockImplementation(() => { throw new DOMException('unavailable', 'SecurityError') })
    await user.click(saveAction())
    const dialog = screen.getByRole('dialog', { name: 'Зберегти шаблон' })
    const input = within(dialog).getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Збережений після повтору' } })
    const submit = within(dialog).getByRole('button', { name: 'Зберегти шаблон' })
    const form = submit.closest('form')!
    act(() => {
      fireEvent.submit(form)
      fireEvent.submit(form)
    })
    expect(open).toHaveBeenCalledTimes(1)
    const error = await catalog().findByRole('alert')
    expect(error).toHaveTextContent(new CustomTemplateError('unavailable').message)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(catalog().queryByText(/Шаблон збережено/)).toBeNull()
    open.mockRestore()
    act(() => {
      store.newProject()
      store.addUnit('cabinet', { width: 700 })
    })
    expect(cabinet().id).toBe(source.id)
    await user.click(catalog().getByRole('button', { name: 'Повторити дію' }))
    expect(screen.getByRole('textbox', { name: 'Назва шаблону' })).toHaveValue('Збережений після повтору')
    await user.click(screen.getByRole('button', { name: 'Зберегти шаблон' }))
    expect(await screen.findByRole('button', { name: 'Додати шаблон «Збережений після повтору»' })).toBeVisible()
    expect(catalog().queryByRole('alert')).toBeNull()
    const [saved] = await createIndexedDbRepository().list()
    expect(saved.params.width).toBe(920)
    expect(cabinet().params.width).toBe(700)
  })
})
