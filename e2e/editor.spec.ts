import { expect, test, type Page } from '@playwright/test'
import { PerspectiveCamera, Vector3 } from 'three'

test('creates a cabinet, adds a shelf and opens the parts specification', async ({ page }) => {
  await page.goto('/')
  const viewportHeight = page.viewportSize()!.height
  const workspaceBox = await page.locator('.workspace').boundingBox()
  const sceneBox = await page.locator('.scene').boundingBox()
  expect(Math.abs((workspaceBox!.y + workspaceBox!.height) - viewportHeight)).toBeLessThanOrEqual(1)
  expect(Math.abs((sceneBox!.y + sceneBox!.height) - viewportHeight)).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Додати полицю' }).click()
  await expect(page.getByRole('button', { name: 'Полиця 2' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Специфікація' }).click()
  await expect(page.getByRole('dialog')).toContainText('Специфікація деталей')
})

test('selects a projected part or its owner by clicking the 3D scene', async ({ page }) => {
  const material = { id: 'oak-18', name: 'Дуб', color: '#b88b60', thickness: 18 }
  const edgeBanding = { sides: [], thickness: 1, includedInFinishedSize: false }
  const panel = {
    role: 'panel', kind: 'panel', thicknessAxis: 'z', material, edgeBanding,
    dimensions: { width: 240, height: 300, depth: 18 },
  }
  const template = { templateId: 'test-template', templateVersion: 1, params: {} }
  const project = {
    version: 2, name: 'Перевірка сцени', looseParts: [],
    units: [
      { ...template, id: 'center', name: 'Пара 1', position: { x: 1200, y: 100, z: -500 }, parts: [
        { ...panel, id: 'center-panel', name: 'Центральна панель', localPosition: { x: -1200, y: 350, z: 500 } },
      ] },
      { ...template, id: 'aside', name: 'Пара 2', position: { x: -2500, y: 0, z: 0 }, parts: [
        { ...panel, id: 'aside-panel', name: 'Бічна панель', localPosition: { x: 0, y: 450, z: 0 } },
      ] },
    ],
  }

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'selection.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  })
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  const unit = tree.getByRole('button', { name: 'Пара 1', exact: true })
  const disclosure = tree.getByRole('button', { name: 'Деталі: Пара 1' })
  const part = tree.getByRole('button', { name: 'Центральна панель' })
  const canvas = page.locator('.scene canvas')
  const clickPanel = async () => {
    const box = await canvas.boundingBox()
    if (!box) throw new Error('The viewport canvas is missing')
    // Click below the pivot so the pointer reaches the exposed panel beneath the Move gizmo.
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 + 28 } })
  }
  const partWidth = page.getByLabel('Ширина, мм', { exact: true })
  await expect(unit).toBeVisible()
  await expect(async () => {
    await clickPanel()
    await expect(part).toHaveAttribute('aria-pressed', 'true', { timeout: 300 })
  }).toPass({ timeout: 5000 })
  await expect(partWidth).toHaveValue('240')

  await disclosure.click()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await expect(part).toBeHidden()
  await expect(partWidth).toHaveValue('240')
  await clickPanel()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  await expect(part).toHaveAttribute('aria-pressed', 'true')

  await disclosure.click()
  await expect(disclosure).toHaveAccessibleDescription('Вибрано деталь')
  await expect(disclosure.locator('.object-tree-selection-marker')).toBeVisible()
  await clickPanel()
  await expect(part).toHaveAttribute('aria-pressed', 'true')
  await expect(disclosure.locator('.object-tree-selection-marker')).toBeHidden()

  await page.getByRole('button', { name: 'Одиниця', exact: true }).click()
  await clickPanel()
  await expect(unit).toHaveAttribute('aria-pressed', 'true')
  await expect(part).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByLabel('X, мм', { exact: true })).toHaveValue('1200')
})

async function resizeViewport(page: Page) {
  const canvas = page.locator('.scene canvas')
  await expect.poll(() => canvas.evaluate((element) => {
    const scene = element.closest('.scene')!
    return element.clientWidth === scene.clientWidth && element.clientHeight === scene.clientHeight
  })).toBe(true)
  const box = (await canvas.boundingBox())!
  const camera = new PerspectiveCamera(42, box.width / box.height, 0.1, 1000)
  camera.position.set(1.8, 1.4, 2.2)
  camera.lookAt(0, 0.45, 0)
  camera.updateMatrixWorld()

  return async (x: number, y: number, z: number, steps = 4) => {
    const point = new Vector3(x, y, z).project(camera)
    await page.mouse.move(box.x + (point.x + 1) * box.width / 2, box.y + (1 - point.y) * box.height / 2, { steps })
  }
}

function resizeHistory(page: Page) {
  return page.evaluate(async (moduleUrl) => {
    const { useEditorStore } = await import(moduleUrl) as typeof import('../src/editor/store')
    const { history, preview } = useEditorStore.getState()
    return { undoEntries: history.undoStack.length, preview: preview !== null }
  }, '/src/editor/store.ts')
}

function boardHistory(page: Page) {
  return page.evaluate(async (moduleUrl) => {
    const { project, history } = (await import(moduleUrl) as typeof import('../src/editor/store')).useEditorStore.getState()
    return {
      height: project.looseParts[0].dimensions.height,
      undoEntries: history.undoStack.length,
      redoEntries: history.redoStack.length,
    }
  }, '/src/editor/store.ts')
}

test('moves one of two units and resizes a unit and a shelf by their handles', async ({ page }) => {
  await page.goto('/')
  const create = page.getByRole('button', { name: 'Створити тумбочку' })
  await create.click()
  await create.click()
  const cabinet = page.getByRole('button', { name: 'Тумбочка', exact: true })
  await cabinet.click()
  const point = await resizeViewport(page)
  const x = page.getByLabel('X, мм', { exact: true })
  const width = page.getByLabel('Ширина, мм', { exact: true })
  await point(0.26, 0.45, 0)
  await page.mouse.down()
  await point(0.38, 0.45, 0)
  await page.mouse.up()
  await expect(x).toHaveValue('120')

  await page.keyboard.press('r')
  const resize = page.getByRole('button', { name: 'Розмір', exact: true })
  await expect(resize).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Грань +X', exact: true })).toBeVisible()
  await point(0.56, 0.45, 0)
  await page.mouse.down()
  await point(0.66, 0.45, 0)
  await expect(width).toHaveValue('900')
  await expect(x).toHaveValue('170')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 3, preview: true })
  await page.mouse.up()
  expect(await resizeHistory(page)).toEqual({ undoEntries: 4, preview: false })
  await expect(cabinet).toHaveAttribute('aria-pressed', 'true')

  const shelf = page.getByRole('button', { name: 'Полиця 1', exact: true }).first()
  await shelf.click()
  const depth = page.getByLabel('Глибина, мм', { exact: true })
  const z = page.getByLabel('Z, мм', { exact: true })
  const thickness = page.getByLabel('Висота (товщина), мм', { exact: true })
  const disabledHandle = page.getByRole('button', { name: 'Грань +Y', exact: true })
  await expect(disabledHandle).toHaveAttribute('aria-disabled', 'true')
  const reason = 'Товщина змінюється у властивостях у полі «Висота (товщина), мм»'
  await expect(disabledHandle).toHaveAttribute('title', reason)
  await expect(disabledHandle).toHaveAccessibleDescription(reason)
  await expect(disabledHandle).toHaveCSS('cursor', 'not-allowed')
  await point(0.17, 0.508, 0.009)
  await page.mouse.down()
  await point(0.17, 0.608, 0.009)
  await page.mouse.up()
  await expect(thickness).toHaveValue('18')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 4, preview: false })
  await expect(shelf).toHaveAttribute('aria-pressed', 'true')

  await point(0.17, 0.459, 0.25)
  await page.mouse.down()
  await point(0.17, 0.459, 0.31)
  await expect(depth).toHaveValue('462')
  await expect(z).toHaveValue('39')
  await thickness.fill('21.5')
  await expect(thickness).toBeFocused()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(depth).toHaveValue('402')
  await expect(thickness).toHaveValue('18')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 4, preview: false })

  await point(0.17, 0.459, 0.25)
  await page.mouse.down()
  await point(0.17, 0.459, 0.32)
  await page.mouse.up()
  await expect(depth).toHaveValue('472')
  await expect(z).toHaveValue('44')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 5, preview: false })
  await expect(shelf).toHaveAttribute('aria-pressed', 'true')

  await thickness.clear()
  await thickness.pressSequentially('24.25')
  await expect(thickness).toBeFocused()
  await thickness.press('Enter')
  await expect(thickness).toHaveValue('24.25')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 6, preview: false })
  await page.getByRole('button', { name: 'Тумбочка 2', exact: true }).click()
  await expect(width).toHaveValue('800')
})

test('waits for a complete decimal before committing an idle thickness edit', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const thickness = page.getByLabel('Висота (товщина), мм', { exact: true })
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))

  await thickness.clear()
  await thickness.pressSequentially('24.')
  await page.clock.fastForward(500)
  expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: false })
  await expect(thickness).toBeFocused()

  await thickness.pressSequentially('25')
  await page.clock.fastForward(500)
  await expect(thickness).toHaveValue('24.25')
  await expect(thickness).toBeFocused()
  expect(await resizeHistory(page)).toEqual({ undoEntries: 2, preview: false })

  await thickness.fill('24.260')
  await thickness.press('ArrowLeft')
  await page.clock.fastForward(500)
  await expect(thickness).toHaveValue('24.260')
  expect(await thickness.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(5)
  await thickness.pressSequentially('5')
  await expect(thickness).toHaveValue('24.2650')
  await thickness.press('Enter')
  await expect(thickness).toHaveValue('24.265')
})

test('clears a dangling decimal on Escape or Enter before subsequent typing', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const thickness = page.getByLabel('Висота (товщина), мм', { exact: true })

  for (const key of ['Escape', 'Enter']) {
    await thickness.press('End')
    await thickness.pressSequentially('.')
    await thickness.press(key)
    await expect(thickness).toHaveValue('40')
    await thickness.press('End')
    await thickness.pressSequentially('5')
    await thickness.press('Enter')
    await expect(thickness).toHaveValue('405')
    await thickness.fill('40')
    await thickness.press('Enter')
  }
})

test('keeps caret edits and Backspace at a dangling decimal out of history', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const thickness = page.getByLabel('Висота (товщина), мм', { exact: true })
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))

  await thickness.clear()
  await thickness.pressSequentially('24.')
  await thickness.press('ArrowLeft')
  await thickness.pressSequentially('3')
  await page.clock.fastForward(500)
  expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: false })
  await expect(thickness).toHaveValue('243.')

  await thickness.clear()
  await thickness.pressSequentially('24.3')
  await thickness.press('Backspace')
  await page.clock.fastForward(500)
  expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: false })
  await expect(thickness).toHaveValue('24.')
  await thickness.blur()
  await expect(thickness).toHaveValue('40')
})

test('keeps externally undone geometry and its redo entry after numeric idle', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const thickness = page.getByLabel('Висота (товщина), мм', { exact: true })
  await thickness.fill('50')
  await thickness.press('Enter')
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))

  await thickness.fill('60')
  await page.evaluate(async (moduleUrl) => {
    const { useEditorStore } = await import(moduleUrl) as typeof import('../src/editor/store')
    useEditorStore.getState().undo()
  }, '/src/editor/store.ts')
  await page.clock.fastForward(500)

  expect(await boardHistory(page)).toEqual({ height: 40, undoEntries: 1, redoEntries: 1 })
  await expect(thickness).toHaveValue('40')
  await expect(thickness).toBeFocused()
})

test('keeps native text Undo inside a field and uses document shortcuts after blur', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const thickness = page.getByLabel('Висота (товщина), мм', { exact: true })
  await thickness.fill('50')
  await thickness.press('Enter')
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))

  await thickness.press('End')
  await thickness.pressSequentially('5')
  await expect(thickness).toHaveValue('505')
  await thickness.press('Control+z')
  await expect(thickness).toHaveValue('50')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 2, preview: false })

  await thickness.blur()
  await page.keyboard.press('Control+z')
  await expect(thickness).toHaveValue('40')
  await page.keyboard.press('Control+Shift+z')
  await expect(thickness).toHaveValue('50')
})

for (const action of ['Undo', 'Redo'] as const) {
  test(`clicking enabled ${action} discards a pending numeric draft before navigating history`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Додати дошку' }).click()
    const field = page.getByLabel('Висота (товщина), мм', { exact: true })
    const undo = page.getByRole('button', { name: 'Скасувати', exact: true })
    const redo = page.getByRole('button', { name: 'Повторити', exact: true })
    await field.fill('50')
    await field.press('Enter')
    if (action === 'Redo') await undo.click()

    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
    await field.fill('60')
    await (action === 'Redo' ? redo : undo).click()
    await page.clock.fastForward(500)

    const expected = action === 'Redo'
      ? { height: 50, undoEntries: 2, redoEntries: 0 }
      : { height: 40, undoEntries: 1, redoEntries: 1 }
    expect(await boardHistory(page)).toEqual(expected)
    await expect(field).toHaveValue(String(expected.height))
    await expect(field).toBeFocused()
  })
}

test('keyboard activates history buttons and a disabled pointer target keeps field focus', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const field = page.getByLabel('Висота (товщина), мм', { exact: true })
  const undo = page.getByRole('button', { name: 'Скасувати', exact: true })
  const redo = page.getByRole('button', { name: 'Повторити', exact: true })
  await field.fill('50')
  await field.press('Enter')
  await undo.focus()
  await page.keyboard.press('Enter')
  expect(await boardHistory(page)).toEqual({ height: 40, undoEntries: 1, redoEntries: 1 })
  await redo.focus()
  await page.keyboard.press('Space')
  expect(await boardHistory(page)).toEqual({ height: 50, undoEntries: 2, redoEntries: 0 })

  await expect(redo).toBeDisabled()
  const target = (await redo.boundingBox())!
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  await field.fill('60')
  await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
  await expect(field).toBeFocused()
  expect(await boardHistory(page)).toEqual({ height: 50, undoEntries: 2, redoEntries: 0 })
  await page.clock.fastForward(500)
  expect(await boardHistory(page)).toEqual({ height: 60, undoEntries: 3, redoEntries: 0 })
})

for (const mode of ['Move', 'Resize'] as const) {
  test(`${mode} owns the gesture while a focused numeric draft is pending`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Створити тумбочку' }).click()
    const resize = mode === 'Resize'
    if (resize) {
      await page.getByRole('button', { name: 'Розмір', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Грань +X', exact: true })).toBeVisible()
    }
    const point = await resizeViewport(page)
    const canvas = page.locator('.scene canvas')
    const captured = () => canvas.evaluate((element) => element.hasPointerCapture(1))
    const z = page.getByLabel('Z, мм', { exact: true })
    const changed = page.getByLabel(resize ? 'Ширина, мм' : 'X, мм', { exact: true })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
    await z.fill('35')
    await point(resize ? 0.44 : 0.26, 0.45, 0)
    // Let Three render its X-axis drag plane after hover while the idle timer is paused.
    if (!resize) await page.clock.runFor(50)
    await page.mouse.down()
    await point(resize ? 0.54 : 0.38, 0.45, 0)
    expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: true })
    expect(await captured()).toBe(true)
    if (resize) await page.clock.fastForward(600)
    await expect(changed).toHaveValue(resize ? '900' : '120')
    await expect(z).toHaveValue('35')
    await expect(z).toBeFocused()
    expect(await captured()).toBe(true)
    expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: true })

    await page.mouse.up()
    await page.clock.fastForward(600)
    expect(await captured()).toBe(false)
    await expect(changed).toHaveValue(resize ? '900' : '120')
    await expect(z).toHaveValue('0')
    expect(await resizeHistory(page)).toEqual({ undoEntries: 2, preview: false })
  })
}

test('reenters the valid range before releasing the same resize gesture', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Розмір', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Грань +X', exact: true })).toBeVisible()
  const point = await resizeViewport(page)
  const width = page.getByLabel('Ширина, мм', { exact: true })
  const x = page.getByLabel('X, мм', { exact: true })
  const canvas = page.locator('.scene canvas')
  await point(0.44, 0.45, 0)
  await page.mouse.down()
  await point(0.34, 0.45, 0)
  await expect(width).toHaveValue('700')
  await point(-0.50, 0.45, 0, 1)
  expect(await canvas.evaluate((element) => element.hasPointerCapture(1))).toBe(true)
  await expect(width).toHaveValue('700')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: true })
  await point(0.52, 0.45, 0, 1)
  await expect(width).toHaveValue('880')
  await expect(x).toHaveValue('40')
  await page.mouse.up()
  expect(await canvas.evaluate((element) => element.hasPointerCapture(1))).toBe(false)
  await expect(width).toHaveValue('880')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 2, preview: false })
})

test('interrupts captured resize drags and commits on release of the initiating button', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  const mode = page.getByRole('button', { name: 'Розмір', exact: true })
  await mode.click()
  const grip = page.getByRole('button', { name: 'Грань +X', exact: true })
  const width = page.getByLabel('Ширина, мм', { exact: true })
  const canvas = page.locator('.scene canvas')
  const point = await resizeViewport(page)

  const beginResize = async () => {
    await expect(grip).toBeVisible()
    await point(0.44, 0.45, 0)
    await page.mouse.down()
    await point(0.54, 0.45, 0)
    await expect(width).toHaveValue('900')
  }
  const expectRestored = async () => {
    await expect(width).toHaveValue('800')
    await point(0.60, 0.45, 0)
    await page.mouse.up()
    expect(await resizeHistory(page)).toEqual({ undoEntries: 1, preview: false })
  }

  await beginResize()
  await canvas.evaluate((element) => element.releasePointerCapture(1))
  // Chromium sends lostpointercapture at the next pointer event.
  await point(0.58, 0.45, 0)
  await expectRestored()

  await beginResize()
  await canvas.dispatchEvent('pointercancel', { pointerId: 1, bubbles: true })
  await expectRestored()

  await beginResize()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expectRestored()

  await beginResize()
  await page.keyboard.press('w')
  await expect(grip).toBeHidden()
  await expectRestored()
  await mode.click()

  await beginResize()
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'left' })
  expect(await resizeHistory(page)).toEqual({ undoEntries: 2, preview: false })
  await point(0.60, 0.45, 0)
  await page.mouse.up({ button: 'right' })
  await expect(width).toHaveValue('900')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 2, preview: false })

  const oldGrip = (await grip.boundingBox())!
  const canvasBox = (await canvas.boundingBox())!
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.85, canvasBox.y + canvasBox.height * 0.7)
  await page.mouse.down()
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.9, canvasBox.y + canvasBox.height * 0.8, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await grip.boundingBox())!.x - oldGrip.x)).toBeGreaterThan(5)
})
