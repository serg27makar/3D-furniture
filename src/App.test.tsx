import { act, fireEvent, render, screen, within } from '@testing-library/react'
import 'fake-indexeddb/auto'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useEditorStore } from './editor/store'
import { parseProjectArchive } from './persistence/projectArchive'

vi.mock('./scene/EditorCanvas', () => ({ EditorCanvas: () => <div aria-label="3D-сцена" /> }))

describe('App', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it.each([
    ['left', 'Ширина (товщина), мм'],
    ['shelf-1', 'Висота (товщина), мм'],
    ['back', 'Глибина (товщина), мм'],
  ])('names the thickness dimension for %s', (role, label) => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [unit] = useEditorStore.getState().project.units
    store.selectPart(unit.parts.find((part) => part.role === role)!.id, unit.id)
    render(<App />)
    expect(screen.getByRole('textbox', { name: label })).toHaveValue('18')
    expect(screen.getByText(label)).toBeVisible()
  })

  it('loads a cabinet template and adds another shelf', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const [cabinet] = useEditorStore.getState().project.units
    expect(cabinet.name).toBe('Тумбочка')
    expect(cabinet.parts.filter((part) => part.kind === 'shelf')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Додати полиці' }))
    expect(useEditorStore.getState().project.units[0].parts.filter((part) => part.kind === 'shelf')).toHaveLength(2)
  })

  it('shows shelf, drawer and door controls together while a cabinet part is selected', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const cabinet = useEditorStore.getState().project.units[0]
    store.selectPart(cabinet.parts.find(({ role }) => role === 'shelf-1')!.id, cabinet.id)

    render(<App />)

    expect(screen.getByRole('group', { name: 'Наповнення шафи' })).toBeVisible()
    expect(screen.getByRole('spinbutton', { name: 'Кількість нових полиць' })).toHaveValue(1)
    expect(screen.getByRole('button', { name: 'Додати полиці' })).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'Що додати' })).toBeVisible()
    for (const label of ['Шухляди', 'Розпашні', 'Подвійні розпашні', 'Розсувні', 'Горизонтально-відкидні']) {
      expect(screen.getByRole('option', { name: label })).toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Додати полицю' })).not.toBeInTheDocument()
  })

  it('adds a shelf in an available slot through the 180 mm cabinet UI', async () => {
    const user = userEvent.setup()
    render(<App />)
    const cabinetHeight = screen.getByRole('spinbutton', { name: 'Висота тумбочки, мм' })
    fireEvent.change(cabinetHeight, { target: { value: '180' } })
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    await user.click(screen.getByRole('button', { name: 'Додати полиці' }))

    expect(screen.getByRole('button', { name: 'Полиця 2' })).toHaveAttribute('aria-pressed', 'true')
    const y = Number((screen.getByRole('textbox', { name: 'Y, мм' }) as HTMLInputElement).value)
    expect(y >= 45 && y <= 153).toBe(true)
    expect(y <= 81 || y >= 117).toBe(true)
    expect(screen.getByRole('textbox', { name: 'Висота (товщина), мм' })).toHaveValue('18')
  })

  it('saves committed geometry and its filename while a cancellable preview is visible', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const store = useEditorStore.getState()
    const [cabinet] = store.project.units
    let token!: ReturnType<typeof store.beginPreview>
    act(() => {
      token = store.beginPreview()
      store.moveUnit(cabinet.id, { x: 50, y: 0, z: 0 }, token)
    })
    expect(screen.getByRole('textbox', { name: 'X, мм' })).toHaveValue('50')

    const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue('blob:project')
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = vi.fn()
    })
    const download = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      download(this.download)
    })
    try {
      await user.click(screen.getByRole('button', { name: 'Зберегти' }))
      expect(download).toHaveBeenCalledWith('Новий проєкт.zip')
      const [blob] = createObjectURL.mock.calls[0]
      const saved = await new Promise<Uint8Array>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
        reader.onerror = () => reject(reader.error)
        reader.readAsArrayBuffer(blob)
      })
      expect(parseProjectArchive(saved)).toEqual({ ok: true, project: store.project })
      expect(useEditorStore.getState().project.units[0].position.x).toBe(50)
      act(() => store.cancelPreview(token))
      expect(useEditorStore.getState().project).toEqual(store.project)
    } finally {
      click.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('adds a board and edits its width in millimeters', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    const width = screen.getByRole('textbox', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '1200')
    await user.tab()
    expect(useEditorStore.getState().project.looseParts[0].dimensions.width).toBe(1200)
  })

  it('starts a new project and changes the selected material', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    await user.selectOptions(screen.getByLabelText('Матеріал'), 'plywood-18')
    expect(useEditorStore.getState().project.looseParts[0].material.name).toBe('Фанера березова')
    await user.click(screen.getByRole('button', { name: 'Новий проєкт' }))
    expect(useEditorStore.getState().project.looseParts).toHaveLength(0)
  })

  it('applies a ready texture to the selected board and clears it', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Текстура' }), 'oak-grain')
    expect(useEditorStore.getState().project.looseParts[0].material.texture).toMatchObject({ kind: 'builtin', id: 'oak-grain' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Текстура' }), 'none')
    expect(useEditorStore.getState().project.looseParts[0].material.texture).toBeUndefined()
  })

  it('turns a texture left and right in quarter turns and supports undo', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Текстура' }), 'oak-grain')
    const left = screen.getByRole('button', { name: 'Повернути текстуру ліворуч на 90°' })
    const right = screen.getByRole('button', { name: 'Повернути текстуру праворуч на 90°' })
    await user.click(left)
    expect(useEditorStore.getState().project.looseParts[0].material.texture?.rotationDeg).toBe(90)
    await user.click(right)
    expect(useEditorStore.getState().project.looseParts[0].material.texture?.rotationDeg).toBe(0)
    await user.click(right)
    expect(useEditorStore.getState().project.looseParts[0].material.texture?.rotationDeg).toBe(270)
    expect(screen.getByText('Напрямок: -90°')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Скасувати' }))
    expect(useEditorStore.getState().project.looseParts[0].material.texture?.rotationDeg).toBe(0)
  })

  it('shows the exact custom material on an imported part and lets the user select the first built-in material', async () => {
    const user = userEvent.setup()
    const store = useEditorStore.getState()
    const material = { id: 'custom-finish', name: 'Олійне покриття', color: '#654321', thickness: 27 }
    const board = {
      id: 'board', name: 'Імпортована дошка', kind: 'board' as const,
      position: { x: 0, y: 30, z: 0 }, dimensions: { width: 250, height: 27, depth: 100 }, material,
    }
    store.replaceProject({ version: 1, name: 'Імпорт', parts: [board] })
    render(<App />)
    await user.click(screen.getByRole('button', { name: board.name }))

    const select = screen.getByRole('combobox', { name: 'Матеріал' })
    expect(select).toHaveValue(material.id)
    expect((within(select).getByRole('option', { name: material.name }) as HTMLOptionElement).selected).toBe(true)
    expect(useEditorStore.getState().project.looseParts[0].material).toEqual(material)
    await user.selectOptions(select, 'oak-board-18')
    expect(select).toHaveValue('oak-board-18')
    expect(useEditorStore.getState().project.looseParts[0].material.id).toBe('oak-board-18')
  })

  it('adds a second standard cabinet after editing the first one', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const [first] = useEditorStore.getState().project.units
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: first.id })
    const tree = within(screen.getByRole('region', { name: 'Об’єкти проєкту' }))
    await user.click(tree.getByRole('button', { name: 'Полиця 1' }))
    const width = screen.getByRole('textbox', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '600')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const { units } = useEditorStore.getState().project
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: units[1].id })
    expect(screen.getByRole('textbox', { name: 'Ширина, мм' })).toHaveValue('800')
    expect(units.map((unit) => unit.parts.find((part) => part.role === 'shelf-1')?.dimensions.width)).toEqual([600, 764])
  })

  it('refreshes the selected shelf fields when the cabinet is resized', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    await user.click(screen.getByRole('button', { name: 'Полиця 1' }))
    const before = useEditorStore.getState()
    const [cabinet] = before.project.units
    expect(screen.getByRole('textbox', { name: 'Ширина, мм' })).toHaveValue('764')
    expect(screen.getByRole('textbox', { name: 'Y, мм' })).toHaveValue('459')

    act(() => before.resizeUnit(cabinet.id, { width: 900, height: 1200 }))

    const after = useEditorStore.getState()
    expect(after.selection).toEqual(before.selection)
    expect(after.project.units[0].parts.find((part) => part.role === 'shelf-1')).toMatchObject({
      dimensions: { width: 864 },
      localPosition: { y: 609 },
    })
    expect(screen.getByRole('textbox', { name: 'Ширина, мм' })).toHaveValue('864')
    expect(screen.getByRole('textbox', { name: 'Y, мм' })).toHaveValue('609')
  })

  it('moves and resizes the selected unit independently of the next template insertion', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const width = screen.getByRole('textbox', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '950')
    expect(width).toHaveFocus()
    expect(useEditorStore.getState().project.units[0].params.width).toBe(800)
    const x = screen.getByRole('textbox', { name: 'X, мм' })
    await user.clear(x)
    await user.type(x, '150.5')
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))

    const [first, second] = useEditorStore.getState().project.units
    expect(first).toMatchObject({ position: { x: 150.5 }, params: { width: 950 } })
    expect(first.parts.find((part) => part.role === 'top')?.dimensions.width).toBe(950)
    expect(second.params.width).toBe(800)
  })

  it('restores the displayed dimension when a unit resize is rejected', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const width = screen.getByRole('textbox', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '20')
    await user.tab()

    expect(screen.getByRole('alert')).toBeVisible()
    expect(width).toHaveValue('800')
    expect(useEditorStore.getState().project.units[0].params.width).toBe(800)
  })

  it('refreshes the selected unit fields when domain commands move or resize it', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const store = useEditorStore.getState()
    const [unit] = store.project.units

    act(() => {
      store.moveUnit(unit.id, { x: 150.5, y: 0, z: -300 })
      store.resizeUnit(unit.id, { width: 950 })
    })

    expect(screen.getByRole('textbox', { name: 'X, мм' })).toHaveValue('150.5')
    expect(screen.getByRole('textbox', { name: 'Ширина, мм' })).toHaveValue('950')

    const x = screen.getByRole('textbox', { name: 'X, мм' })
    await user.clear(x)
    act(() => store.moveUnit(unit.id, { x: 0, y: 0, z: -300 }))
    expect(x).toHaveValue('0')
    expect(x).toHaveFocus()
  })

  it('discards a stale shelf draft and retains focus when the owner is resized elsewhere', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    await user.click(screen.getByRole('button', { name: 'Полиця 1' }))
    const store = useEditorStore.getState()
    const [unit] = store.project.units
    const width = screen.getByRole('textbox', { name: 'Ширина, мм' })
    await user.clear(width)
    await user.type(width, '741.25')
    act(() => store.resizeUnit(unit.id, { width: 950 }))
    expect(width).toHaveFocus()
    expect(width).toHaveValue('914')

    await user.keyboard('{Enter}')
    const after = useEditorStore.getState()
    expect(after.project.units[0].parts.find(({ role }) => role === 'shelf-1')?.dimensions.width).toBe(914)
    expect(after.history.undoStack).toHaveLength(2)
    act(() => after.undo())
    expect(width).toHaveValue('764')
  })

  it('commits an exact thickness without adopting the width from an active resize preview', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    const store = useEditorStore.getState()
    const part = store.project.looseParts[0]
    const height = screen.getByRole('textbox', { name: 'Висота (товщина), мм' })
    await user.clear(height)
    await user.type(height, '24.25')
    act(() => {
      const token = store.beginPreview()
      store.resizePartFace({ type: 'part', partId: part.id }, { axis: 'x', side: 'max' }, 100, token)
    })
    expect(screen.getByRole('textbox', { name: 'Ширина, мм' })).toHaveValue(String(part.dimensions.width + 100))

    await user.keyboard('{Enter}')
    const after = useEditorStore.getState()
    expect(after.preview).toBeNull()
    expect(after.project.looseParts[0].dimensions).toEqual({ ...part.dimensions, height: 24.25 })
  })

  it('commits an exact position axis without adopting offsets from an active unit resize preview', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const store = useEditorStore.getState()
    const unit = store.project.units[0]
    const z = screen.getByRole('textbox', { name: 'Z, мм' })
    await user.clear(z)
    await user.type(z, '-31.25')
    act(() => {
      const token = store.beginPreview()
      store.resizeUnitFace(unit.id, { axis: 'x', side: 'max' }, 100, token)
    })
    expect(screen.getByRole('textbox', { name: 'X, мм' })).toHaveValue('50')

    await user.keyboard('{Enter}')
    const after = useEditorStore.getState()
    expect(after.preview).toBeNull()
    expect(after.project.units[0].position).toEqual({ x: 0, y: 0, z: -31.25 })
    expect(after.project.units[0].params.width).toBe(800)
  })

  it.each(['unit', 'part'] as const)('discards a pending %s draft when selection changes just before the idle timer', (kind) => {
    vi.useFakeTimers()
    try {
      const store = useEditorStore.getState()
      store.addUnit('cabinet')
      store.addUnit('cabinet')
      const before = useEditorStore.getState().project
      const [first, second] = before.units
      const select = (unit: typeof first) => {
        if (kind === 'unit') store.selectUnit(unit.id)
        else store.selectPart(unit.parts.find(({ role }) => role === 'shelf-1')!.id, unit.id)
      }
      select(first)
      render(<App />)
      const width = screen.getByRole('textbox', { name: 'Ширина, мм' })
      width.focus()
      fireEvent.change(width, { target: { value: '725.5' } })
      act(() => {
        select(second)
        vi.advanceTimersByTime(500)
      })

      expect(useEditorStore.getState().project).toBe(before)
      expect(screen.getByRole('textbox', { name: 'Ширина, мм' })).toHaveValue(kind === 'unit' ? '800' : '764')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([false, true])('invalidates a pending draft when history changes in the same batch (redo: %s)', (redo) => {
    vi.useFakeTimers()
    try {
      const store = useEditorStore.getState()
      store.addBoard()
      const { dimensions } = useEditorStore.getState().project.looseParts[0]
      store.updateSelected({ dimensions: { ...dimensions, height: 50 } })
      render(<App />)
      const height = screen.getByLabelText('Висота (товщина), мм')
      height.focus()
      fireEvent.change(height, { target: { value: '60' } })

      act(() => {
        store.undo()
        if (redo) store.redo()
        vi.advanceTimersByTime(500)
      })

      const state = useEditorStore.getState()
      expect(state.project.looseParts[0].dimensions.height).toBe(redo ? 50 : 40)
      expect(state.history.undoStack).toHaveLength(redo ? 2 : 1)
      expect(state.history.redoStack).toHaveLength(redo ? 0 : 1)
      expect(height).toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['commit', 'cancel'] as const)('drops a pending number after a pointer preview ends by %s without geometry changes', (end) => {
    vi.useFakeTimers()
    try {
      const store = useEditorStore.getState()
      store.addUnit('cabinet')
      render(<App />)
      const z = screen.getByRole('textbox', { name: 'Z, мм' })
      z.focus()
      fireEvent.change(z, { target: { value: '35' } })
      const token = store.beginPreview('move')
      act(() => vi.advanceTimersByTime(500))
      expect(useEditorStore.getState().preview?.token).toBe(token)
      expect(z).toHaveValue('35')

      act(() => {
        if (end === 'commit') store.commitPreview(token)
        else store.cancelPreview(token)
        vi.advanceTimersByTime(500)
      })
      expect(z).toHaveValue('0')
      expect(z).toHaveFocus()
      expect(useEditorStore.getState().history.undoStack).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops a pending number when a live resize becomes a committed change', () => {
    vi.useFakeTimers()
    try {
      const store = useEditorStore.getState()
      store.addBoard()
      const [part] = useEditorStore.getState().project.looseParts
      render(<App />)
      const height = screen.getByLabelText('Висота (товщина), мм')
      height.focus()
      fireEvent.change(height, { target: { value: '60' } })
      let token: ReturnType<typeof store.beginPreview>
      act(() => {
        token = store.beginPreview()
        store.resizePartFace({ type: 'part', partId: part.id }, { axis: 'x', side: 'max' }, 100, token)
      })
      expect(height).toHaveValue('60')
      act(() => {
        store.commitPreview(token)
        vi.advanceTimersByTime(500)
      })

      const state = useEditorStore.getState()
      expect(state.project.looseParts[0].dimensions).toEqual({ ...part.dimensions, width: part.dimensions.width + 100 })
      expect(state.history.undoStack).toHaveLength(2)
      expect(height).toHaveValue('40')
      expect(height).toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })

  it('exposes Undo and Redo with shortcuts that preserve active text editing', async () => {
    const user = userEvent.setup()
    render(<App />)
    const undo = screen.getByRole('button', { name: 'Скасувати' })
    const redo = screen.getByRole('button', { name: 'Повторити' })
    expect(undo).toBeDisabled()
    expect(redo).toBeDisabled()

    const add = screen.getByRole('button', { name: 'Додати дошку' })
    await user.click(add)
    expect(undo).toBeEnabled()
    await user.click(undo)
    expect(undo).toBeDisabled()
    expect(redo).toBeEnabled()
    expect(useEditorStore.getState().project.looseParts).toHaveLength(0)
    await user.click(redo)
    expect(redo).toBeDisabled()

    const height = screen.getByLabelText('Висота (товщина), мм')
    await user.click(height)
    expect(fireEvent.keyDown(height, { key: 'z', ctrlKey: true })).toBe(true)
    expect(fireEvent.keyDown(height, { key: 'Z', metaKey: true, shiftKey: true })).toBe(true)
    expect(height).toHaveFocus()
    expect(useEditorStore.getState().project.looseParts).toHaveLength(1)

    await user.click(add)
    expect(fireEvent.keyDown(add, { key: 'z', ctrlKey: true })).toBe(false)
    expect(useEditorStore.getState().project.looseParts).toHaveLength(1)
    expect(fireEvent.keyDown(add, { key: 'Z', metaKey: true, shiftKey: true })).toBe(false)
    expect(useEditorStore.getState().project.looseParts).toHaveLength(2)
  })

  it.each(['Скасувати', 'Повторити'] as const)('freezes pending numeric writes across a held history press on %s', (label) => {
    vi.useFakeTimers()
    try {
      const store = useEditorStore.getState()
      store.addBoard()
      const { dimensions } = useEditorStore.getState().project.looseParts[0]
      store.updateSelected({ dimensions: { ...dimensions, height: 50 } })
      const redo = label === 'Повторити'
      if (redo) store.undo()
      render(<App />)
      const field = screen.getByLabelText('Висота (товщина), мм')
      const button = screen.getByRole('button', { name: label })
      field.focus()
      fireEvent.change(field, { target: { value: '60' } })
      const before = useEditorStore.getState()

      const movesFocus = fireEvent.pointerDown(button, { button: 0, isPrimary: true })
      // JSDOM does not perform the browser's pointer focus default.
      if (movesFocus) act(() => button.focus())
      act(() => vi.advanceTimersByTime(500))
      expect(useEditorStore.getState().project).toBe(before.project)
      expect(useEditorStore.getState().history).toBe(before.history)
      expect(field).toHaveFocus()

      fireEvent.click(button)
      act(() => vi.advanceTimersByTime(500))
      const after = useEditorStore.getState()
      expect(after.project.looseParts[0].dimensions.height).toBe(redo ? 50 : 40)
      expect(after.history.undoStack).toHaveLength(redo ? 2 : 1)
      expect(after.history.redoStack).toHaveLength(redo ? 0 : 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('duplicates the selected part through its properties and selects the copy', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Додати дошку' }))
    await user.click(screen.getByRole('button', { name: 'Дублювати деталь' }))

    const tree = within(screen.getByRole('region', { name: 'Об’єкти проєкту' }))
    expect(tree.getByRole('button', { name: 'Дошка (копія)' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('duplicates and deletes the selected unit through its properties', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Створити тумбочку' }))
    const [original] = useEditorStore.getState().project.units
    await user.click(screen.getByRole('button', { name: 'Дублювати' }))

    const [, copy] = useEditorStore.getState().project.units
    expect(copy.id).not.toBe(original.id)
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: copy.id })
    const tree = within(screen.getByRole('region', { name: 'Об’єкти проєкту' }))
    const copyButton = tree.getByRole('button', { name: copy.name })
    expect(copyButton).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Видалити' }))
    expect(copyButton).not.toBeInTheDocument()
    expect(useEditorStore.getState().selection).toBeNull()
    expect(useEditorStore.getState().project.units).toEqual([original])
  })
})
