import { expect, test, type Page } from '@playwright/test'
import { PerspectiveCamera, Vector3 } from 'three'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { getFinishedPartBounds } from '../src/domain/edgeBanding'
import type { FurnitureProjectV2 } from '../src/domain/types'
import { addUnit } from '../src/domain/units'

test('keeps an edge hinge and its numeric opening angle through undo and project reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const axis = page.getByRole('combobox', { name: 'Вісь обертання' })
  await axis.click()
  await expect(page.getByRole('listbox', { name: 'Вісь обертання' }).getByRole('option')).toHaveCount(13)
  await page.getByRole('option', { name: 'вертикальний край: ліворуч, спереду' }).click()
  await expect(axis).toContainText('вертикальний край: ліворуч, спереду')
  const angle = page.getByRole('textbox', { name: 'Кут навколо краю, °' })
  await angle.fill('85')
  await angle.press('Enter')
  const saved = await downloadProject(page)
  expect(saved.project.looseParts[0].rotationEdge).toEqual({ axis: 'y', first: 'min', second: 'max' })
  expect(saved.project.looseParts[0].edgeRotationAngle).toBe(85)
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(angle).toHaveValue('0')
  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(saved.path)
  const reopened = (await downloadProject(page)).project
  expect(reopened.looseParts[0].rotationEdge).toEqual(saved.project.looseParts[0].rotationEdge)
  expect(reopened.looseParts[0].edgeRotationAngle).toBe(85)
})

test('shows a temporary edge highlight while hovering the rotation list', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const canvas = page.locator('.scene canvas')
  const before = await canvas.screenshot()
  await page.getByRole('combobox', { name: 'Вісь обертання' }).click()
  await page.getByRole('option', { name: 'вертикальний край: ліворуч, спереду' }).hover()
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const { useEditorStore } = await import(moduleUrl) as typeof import('../src/editor/store')
    return useEditorStore.getState().rotationEdgeHover?.edge
  }, '/src/editor/store.ts')).toEqual({ axis: 'y', first: 'min', second: 'max' })
  await expect.poll(async () => Buffer.compare(await canvas.screenshot(), before)).not.toBe(0)
  await page.mouse.move(1000, 120)
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const { useEditorStore } = await import(moduleUrl) as typeof import('../src/editor/store')
    return useEditorStore.getState().rotationEdgeHover
  }, '/src/editor/store.ts')).toBeUndefined()
  expect((await downloadProject(page)).project.looseParts[0].rotationEdge).toBeUndefined()
})

test('previews an edge on a cabinet part selected from its template', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Права боковина', exact: true }).click()
  const canvas = page.locator('.scene canvas')
  const before = await canvas.screenshot()
  await page.getByRole('combobox', { name: 'Вісь обертання' }).click()
  await page.getByRole('option', { name: 'вертикальний край: праворуч, спереду' }).hover()
  await expect.poll(async () => Buffer.compare(await canvas.screenshot(), before)).not.toBe(0)
  const popup = (await page.getByRole('listbox', { name: 'Вісь обертання' }).boundingBox())!
  const saveButton = (await page.getByRole('button', { name: 'Зберегти', exact: true }).boundingBox())!
  expect(popup.y).toBeGreaterThanOrEqual(saveButton.y + saveButton.height)
  const saved = (await downloadProject(page)).project
  expect(saved.units[0].parts.find((part) => part.name === 'Права боковина')?.rotationEdge).toBeUndefined()
})

test('selects a door hinge by clicking its highlighted edge in the 3D scene', async ({ page }) => {
  const panel = {
    id: 'door', name: 'Дверцята', role: 'door', kind: 'panel', thicknessAxis: 'z',
    localPosition: { x: 0, y: 450, z: 0 }, dimensions: { width: 400, height: 600, depth: 18 },
    material: { id: 'oak-18', name: 'Дуб', color: '#b88b60', thickness: 18 },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  }
  await page.goto('/')
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles({
    name: 'hinge.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 2, name: 'Шафа', units: [], looseParts: [panel] })),
  })
  await page.getByRole('button', { name: 'Дверцята', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Дверцята', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Обертання', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Обертання', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const movePointer = await resizeViewport(page)
  await movePointer(-0.19, 0.55, 0.009, 1)
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.getByRole('combobox', { name: 'Вісь обертання' })).toContainText('вертикальний край: ліворуч, спереду')
  const canvas = (await page.locator('.scene canvas').boundingBox())!
  await page.mouse.move(canvas.x + 270, canvas.y + 334)
  await page.mouse.down()
  const dragging = await page.evaluate(async (moduleUrl) => {
    const { useEditorStore } = await import(moduleUrl) as typeof import('../src/editor/store')
    return useEditorStore.getState().preview !== null
  }, '/src/editor/store.ts')
  expect(dragging).toBe(true)
  await page.mouse.move(canvas.x + 310, canvas.y + 347, { steps: 8 })
  await expect(page.getByRole('textbox', { name: 'Кут навколо краю, °' })).not.toHaveValue('0')
  await page.mouse.up()
})

async function downloadProject(page: Page) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Зберегти', exact: true }).click()
  const path = await (await pending).path()
  const files = unzipSync(await readFile(path))
  const project = JSON.parse(strFromU8(files['project.json']))
  expect(project.archiveVersion).toBe(1)
  delete project.archiveVersion
  return { path, project: project as FurnitureProjectV2 }
}

test('adds cabinet drawers and horizontal doors and keeps them through resize and project save', async ({ page }) => {
  await page.goto('/')
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  const cabinet = tree.getByRole('button', { name: 'Тумбочка', exact: true })
  await expect(cabinet).toHaveAttribute('aria-pressed', 'true')
  const addDrawers = page.getByRole('button', { name: 'Додати шухляди' })
  const opening = page.getByRole('combobox', { name: 'Відділення' })
  const kind = page.getByRole('combobox', { name: 'Що додати' })

  await kind.selectOption('drawer-stack')
  await page.getByRole('spinbutton', { name: 'Кількість шухляд' }).fill('3')
  await addDrawers.click()
  await expect(page.locator('.facade-module-list')).toContainText('Шухляди')
  await expect(addDrawers).toBeDisabled()

  const nextOpening = opening.locator('option').nth(1)
  await opening.selectOption(await nextOpening.getAttribute('value') ?? '')
  await kind.selectOption('horizontal-lift')
  await page.getByRole('spinbutton', { name: 'Кількість стулок' }).fill('1')
  await page.getByRole('button', { name: 'Додати дверцята' }).click()
  await expect(page.locator('.facade-module-list')).toContainText('Горизонтально-відкидні')

  await cabinet.click()
  const width = page.getByLabel('Ширина, мм', { exact: true })
  await width.fill('920')
  await width.press('Enter')
  const saved = await downloadProject(page)
  const cabinetUnit = saved.project.units[0]
  expect(cabinetUnit.params.width).toBe(920)
  expect(cabinetUnit.facadeModules).toHaveLength(2)
  expect(cabinetUnit.parts.filter(({ role }) => role?.startsWith('facade-')).length).toBeGreaterThan(0)

  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(saved.path)
  const reopened = (await downloadProject(page)).project
  expect(reopened).toEqual(saved.project)
})

test('adds a shelf to the selected custom cabinet beside a built-in cabinet', async ({ page }) => {
  await page.goto('/')
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Зберегти як шаблон' }).click()
  const dialog = page.getByRole('dialog', { name: 'Зберегти шаблон' })
  await dialog.getByRole('textbox').fill('Майстерня')
  await dialog.getByRole('button', { name: 'Зберегти шаблон' }).click()
  const addTemplate = page.getByRole('button', { name: 'Додати шаблон «Майстерня»' })
  await addTemplate.click()
  const custom = tree.getByRole('button', { name: 'Майстерня', exact: true })
  await expect(custom).toHaveAttribute('aria-pressed', 'true')
  const before = (await downloadProject(page)).project

  const addShelf = page.getByRole('button', { name: 'Додати полиці' })
  await addShelf.click()
  const after = (await downloadProject(page)).project
  expect(after.units[0]).toEqual(before.units[0])
  expect(after.units[1].parts.slice(0, -1)).toEqual(before.units[1].parts)
  expect(after.units[1].parts.at(-1)).toMatchObject({ name: 'Полиця 2', role: 'shelf-2' })
  const newShelf = custom.locator('../..').getByRole('button', { name: 'Полиця 2', exact: true })
  await expect(newShelf).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(custom).toHaveAttribute('aria-pressed', 'true')
  expect((await downloadProject(page)).project).toEqual(before)
  await page.getByRole('button', { name: 'Повторити', exact: true }).click()
  await expect(newShelf).toHaveAttribute('aria-pressed', 'true')
  expect((await downloadProject(page)).project).toEqual(after)

  await page.reload()
  await addTemplate.click()
  await expect(custom).toHaveAttribute('aria-pressed', 'true')
  expect((await downloadProject(page)).project.units[0].parts).toEqual(before.units[1].parts.map(
    (part) => ({ ...part, id: expect.any(String) }),
  ))
  await addShelf.click()
  await expect(newShelf).toHaveAttribute('aria-pressed', 'true')
})

test('reuses an edited template after reload and opens its independent project units after deleting the template', async ({ page }) => {
  await page.goto('/')
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  const catalog = page.getByRole('region', { name: 'Користувацькі шаблони' })
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Додати полиці' }).click()
  const material = page.getByRole('combobox', { name: 'Матеріал' })
  await material.selectOption('plywood-18')
  const front = page.getByRole('checkbox', { name: 'Передня', exact: true })
  await front.check()
  const bandThickness = page.getByRole('textbox', { name: 'Товщина кромки, мм' })
  await bandThickness.fill('2,5')
  await bandThickness.press('Enter')
  await tree.getByRole('button', { name: 'Задня стінка', exact: true }).click()
  await page.getByRole('button', { name: 'Видалити деталь' }).click()
  await tree.getByRole('button', { name: 'Тумбочка', exact: true }).click()
  const x = page.getByRole('textbox', { name: 'X, мм' })
  await x.fill('1200')
  await x.press('Enter')
  const [source] = (await downloadProject(page)).project.units

  const saveAction = page.getByRole('button', { name: 'Зберегти як шаблон' })
  await saveAction.click()
  const dialog = page.getByRole('dialog', { name: 'Зберегти шаблон' })
  await expect(dialog.getByRole('textbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(saveAction).toBeFocused()
  await saveAction.click()
  await dialog.getByRole('textbox').fill('  Майстерня   600  ')
  await dialog.getByRole('button', { name: 'Зберегти шаблон' }).click()
  const add = catalog.getByRole('button', { name: 'Додати шаблон «Майстерня 600»' })
  await expect(add).toBeVisible()
  await expect(catalog.getByRole('status')).toHaveText('Шаблон збережено.')

  await page.reload()
  await expect(add).toBeVisible()
  const undo = page.getByRole('button', { name: 'Скасувати', exact: true })
  await expect(undo).toBeDisabled()
  await add.click()
  await undo.click()
  await expect(tree.getByRole('button', { name: 'Майстерня 600', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Повторити', exact: true }).click()
  await add.click()
  const second = tree.getByRole('button', { name: 'Майстерня 600 2', exact: true })
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Дублювати', exact: true }).click()
  const three = (await downloadProject(page)).project
  const allIds = three.units.flatMap(({ id, parts }) => [id, ...parts.map((part) => part.id)])
  const sourceIds = new Set([source.id, ...source.parts.map(({ id }) => id)])
  expect(new Set(allIds).size).toBe(allIds.length)
  expect(allIds.every((id) => !sourceIds.has(id))).toBe(true)
  const stripIds = (parts: typeof source.parts) => parts.map((part) => ({ ...part, id: undefined }))
  for (const unit of three.units) {
    expect(stripIds(unit.parts)).toEqual(stripIds(source.parts))
    expect(unit.params).toEqual(source.params)
    expect(unit.position).not.toEqual(source.position)
  }
  expect(new Set(three.units.map(({ position }) => JSON.stringify(position))).size).toBe(3)

  const secondRow = second.locator('../..')
  await secondRow.getByRole('button', { name: 'Полиця 2', exact: true }).click()
  await front.uncheck()
  const edited = (await downloadProject(page)).project
  expect(edited.units[0]).toEqual(three.units[0])
  expect(edited.units[2]).toEqual(three.units[2])
  expect(edited.units[1].parts.find(({ role }) => role === 'shelf-2')?.edgeBanding.sides).toEqual([])
  await add.click()
  await expect(tree.getByRole('button', { name: 'Майстерня 600 3', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const fourth = (await downloadProject(page)).project.units[3]
  expect(stripIds(fourth.parts)).toEqual(stripIds(source.parts))

  await catalog.getByRole('button', { name: 'Дії шаблону «Майстерня 600»' }).click()
  await catalog.getByRole('button', { name: 'Перейменувати', exact: true }).click()
  const rename = page.getByRole('dialog', { name: 'Перейменувати шаблон' })
  await rename.getByRole('textbox').fill('Шафа майстра')
  await rename.getByRole('button', { name: 'Перейменувати' }).click()
  const actions = catalog.getByRole('button', { name: 'Дії шаблону «Шафа майстра»' })
  await expect(actions).toBeVisible()
  await expect(catalog.getByRole('heading')).toBeFocused()
  await expect(add).toHaveCount(0)
  await actions.click()
  await catalog.getByRole('button', { name: 'Видалити шаблон' }).click()
  const remove = page.getByRole('dialog', { name: 'Видалити шаблон' })
  await expect(remove.getByRole('button', { name: 'Скасувати' })).toBeFocused()
  await remove.getByRole('button', { name: 'Скасувати' }).click()
  await expect(actions).toBeFocused()
  await actions.click()
  await catalog.getByRole('button', { name: 'Видалити шаблон' }).click()
  await remove.getByRole('button', { name: 'Видалити шаблон' }).click()
  await expect(catalog.getByText('Користувацьких шаблонів ще немає.')).toBeVisible()
  const saved = await downloadProject(page)
  expect(saved.project.units).toEqual([...edited.units, fourth])

  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(saved.path)
  await expect(catalog.getByText('Користувацьких шаблонів ще немає.')).toBeVisible()
  await expect(second).toBeVisible()
  expect((await downloadProject(page)).project).toEqual(saved.project)
})

async function verifySaveTemplateRetry(page: Page, keepOpener: boolean) {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open
    Object.defineProperty(IDBFactory.prototype, 'open', {
      configurable: true,
      value(this: IDBFactory, ...args: Parameters<IDBFactory['open']>) {
        if (document.documentElement.dataset.allowTemplates !== 'true') throw new DOMException('Blocked by test', 'SecurityError')
        return open.apply(this, args)
      },
    })
  })
  await page.goto('/')
  const catalog = page.getByRole('region', { name: 'Користувацькі шаблони' })
  const alert = catalog.getByRole('alert')
  await expect(alert).toContainText('Локальне сховище шаблонів недоступне')
  await page.evaluate(() => { document.documentElement.dataset.allowTemplates = 'true' })
  await catalog.getByRole('button', { name: 'Оновити список' }).click()
  await expect(catalog.getByText('Користувацьких шаблонів ще немає.')).toBeVisible()
  await expect(catalog.getByRole('heading')).toBeFocused()
  await page.evaluate(() => { document.documentElement.dataset.allowTemplates = 'false' })
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  const saveOpener = page.getByRole('button', { name: 'Зберегти як шаблон' })
  await saveOpener.click()
  const dialog = page.getByRole('dialog', { name: 'Зберегти шаблон' })
  await dialog.getByRole('textbox').fill('Локальний шаблон')
  await dialog.getByRole('button', { name: 'Зберегти шаблон' }).click()
  await expect(dialog).toBeHidden()
  await expect(catalog.getByText('Шаблон збережено.')).toHaveCount(0)
  const retry = catalog.getByRole('button', { name: 'Повторити дію' })
  await expect(retry).toBeFocused()
  await page.evaluate(() => { document.documentElement.dataset.allowTemplates = 'true' })
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('textbox')).toHaveValue('Локальний шаблон')
  await page.keyboard.press('Escape')
  await expect(retry).toBeFocused()
  if (!keepOpener) {
    await page.getByRole('button', { name: 'Новий проєкт' }).click()
    await expect(saveOpener).toHaveCount(0)
    await retry.focus()
  }
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('textbox')).toHaveValue('Локальний шаблон')
  await page.keyboard.press('Enter')
  const saved = catalog.getByRole('button', { name: 'Додати шаблон «Локальний шаблон»' })
  await expect(saved).toBeVisible()
  await expect(alert).toHaveCount(0)
  await expect(keepOpener ? saveOpener : saved).toBeFocused()
}

for (const keepOpener of [true, false]) {
  test(`shows IndexedDB errors with retry and focuses ${keepOpener ? 'the save opener' : 'the saved template'} after success`,
    ({ page }) => verifySaveTemplateRetry(page, keepOpener))
}

async function saveCabinetTemplate(page: Page, name: string) {
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Зберегти як шаблон' }).click()
  const dialog = page.getByRole('dialog', { name: 'Зберегти шаблон' })
  await dialog.getByRole('textbox').fill(name)
  await dialog.getByRole('button', { name: 'Зберегти шаблон' }).click()
  await expect(page.getByRole('button', { name: `Додати шаблон «${name}»` })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Зберегти як шаблон' })).toBeFocused()
}

test('searches built-in and custom template names and clears with Escape', async ({ page }) => {
  await page.goto('/')
  await saveCabinetTemplate(page, 'Синій комод')
  const query = page.getByRole('searchbox', { name: 'Пошук шаблонів' })
  const builtIn = page.getByRole('button', { name: 'Створити тумбочку' })
  const custom = page.getByRole('button', { name: 'Додати шаблон «Синій комод»' })
  await query.fill('  СИНІИ\u0306   КОМ ')
  await expect(custom).toBeVisible()
  await expect(builtIn).toBeHidden()
  const clear = page.getByRole('button', { name: 'Очистити пошук шаблонів' })
  const actions = page.getByRole('button', { name: 'Дії шаблону «Синій комод»' })
  await page.keyboard.press('Tab')
  await expect(clear).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(custom).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(actions).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(actions).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(actions).toHaveAttribute('aria-expanded', 'false')
  await expect(actions).toBeFocused()
  await query.fill('ТУМБОЧ')
  await expect(custom).toBeHidden()
  await expect(builtIn).toBeVisible()
  await query.fill('годинник')
  await expect(page.getByText('За цим запитом шаблонів не знайдено.')).toBeVisible()
  await query.press('Escape')
  await expect(query).toBeFocused()
  await expect(query).toHaveValue('')
  await expect(builtIn).toBeVisible()
  await expect(custom).toBeVisible()
})

test('refreshes a focused tab after another tab renames a template without clearing search', async ({ page, context }) => {
  await page.goto('/')
  await saveCabinetTemplate(page, 'Спільний комод')
  const search = page.getByRole('searchbox', { name: 'Пошук шаблонів' })
  await search.fill('спільний')

  const other = await context.newPage()
  await other.goto('/')
  const catalog = other.getByRole('region', { name: 'Користувацькі шаблони' })
  await catalog.getByRole('button', { name: 'Дії шаблону «Спільний комод»' }).click()
  await catalog.getByRole('button', { name: 'Перейменувати' }).click()
  const rename = other.getByRole('dialog', { name: 'Перейменувати шаблон' })
  await rename.getByRole('textbox').fill('Спільний новий комод')
  await rename.getByRole('button', { name: 'Перейменувати' }).click()
  await expect(catalog.getByRole('button', { name: 'Додати шаблон «Спільний новий комод»' })).toBeVisible()

  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(search).toHaveValue('спільний')
  await expect(search).toBeFocused()
  await expect(page.getByRole('button', { name: 'Додати шаблон «Спільний новий комод»' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Додати шаблон «Спільний комод»' })).toHaveCount(0)

  const actions = page.getByRole('button', { name: 'Дії шаблону «Спільний новий комод»' })
  await actions.focus()
  await catalog.getByRole('button', { name: 'Дії шаблону «Спільний новий комод»' }).click()
  await catalog.getByRole('button', { name: 'Видалити шаблон' }).click()
  const confirm = other.getByRole('dialog', { name: 'Видалити шаблон' })
  await confirm.getByRole('button', { name: 'Видалити шаблон' }).click()
  await expect(catalog.getByText('Користувацьких шаблонів ще немає.')).toBeVisible()

  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(actions).toHaveCount(0)
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('спільний')
})

for (const operation of ['вставлення', 'перейменування', 'видалення'] as const) {
  test(`recovers stale ${operation} after another tab deletes the definition`, async ({ page, context }) => {
    // Force decisions at the action boundary, independently of the advisory focus refresh.
    await page.addInitScript(() => window.addEventListener('focus', (event) => event.stopImmediatePropagation(), true))
    await page.goto('/')
    const name = 'Спільний комод'
    await saveCabinetTemplate(page, name)
    const catalog = page.getByRole('region', { name: 'Користувацькі шаблони' })
    const add = catalog.getByRole('button', { name: `Додати шаблон «${name}»` })
    const actions = catalog.getByRole('button', { name: `Дії шаблону «${name}»` })
    const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
    const created = tree.getByRole('button', { name, exact: true })
    await add.click()
    await expect(created).toBeVisible()

    const second = await context.newPage()
    await second.goto('/')
    const otherCatalog = second.getByRole('region', { name: 'Користувацькі шаблони' })
    await otherCatalog.getByRole('button', { name: `Дії шаблону «${name}»` }).click()
    await otherCatalog.getByRole('button', { name: 'Видалити шаблон' }).click()
    const otherConfirmation = second.getByRole('dialog', { name: 'Видалити шаблон' })
    await otherConfirmation.getByRole('button', { name: 'Видалити шаблон' }).click()
    await expect(otherCatalog.getByText('Користувацьких шаблонів ще немає.')).toBeVisible()

    await expect(add).toBeVisible()
    if (operation === 'вставлення') {
      await add.click()
    } else {
      await actions.click()
      if (operation === 'перейменування') {
        await catalog.getByRole('button', { name: 'Перейменувати' }).click()
        const rename = page.getByRole('dialog', { name: 'Перейменувати шаблон' })
        await rename.getByRole('textbox').fill('Застаріла правка')
        await rename.getByRole('button', { name: 'Перейменувати' }).click()
      } else {
        await catalog.getByRole('button', { name: 'Видалити шаблон' }).click()
        const confirm = page.getByRole('dialog', { name: 'Видалити шаблон' })
        await confirm.getByRole('button', { name: 'Видалити шаблон' }).click()
      }
    }
    await expect(catalog.getByText('Шаблон більше не доступний у бібліотеці.')).toBeVisible()
    await expect(catalog.getByText('Користувацьких шаблонів ще немає.')).toBeVisible()
    await expect(catalog.getByRole('button', { name: 'Повторити дію' })).toHaveCount(0)
    await expect(created).toBeVisible()
    await expect(tree.getByRole('button', { name: `${name} 2`, exact: true })).toHaveCount(0)
    await catalog.getByRole('button', { name: 'Закрити повідомлення' }).click()
    await expect(catalog.getByText('Шаблон більше не доступний у бібліотеці.')).toBeHidden()
  })
}

test('creates a cabinet, adds a shelf and opens the parts specification', async ({ page }) => {
  await page.goto('/')
  const viewportHeight = page.viewportSize()!.height
  const workspaceBox = await page.locator('.workspace').boundingBox()
  const sceneBox = await page.locator('.scene').boundingBox()
  expect(Math.abs((workspaceBox!.y + workspaceBox!.height) - viewportHeight)).toBeLessThanOrEqual(1)
  expect(Math.abs((sceneBox!.y + sceneBox!.height) - viewportHeight)).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Додати полиці' }).click()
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
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles({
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

test('resizes both arms of a corner bench with the cage after editing a cushion thickness', async ({ page }) => {
  await page.goto('/')
  const fixture = addUnit({ version: 2, name: 'Перевірка кутової лавки', units: [], looseParts: [] }, 'corner-bench')
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles({
    name: 'bench.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  })
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  const cushion = tree.getByRole('button', { name: 'Кутова подушка сидіння', exact: true })
  await cushion.click()
  const thickness = page.getByRole('textbox', { name: 'Висота (товщина), мм' })
  await thickness.fill('76')
  await thickness.press('Enter')
  await tree.getByRole('button', { name: 'Кутова лавка', exact: true }).click()
  await page.getByRole('button', { name: 'Розмір', exact: true }).click()
  const point = await resizeViewport(page)
  const right = page.getByRole('textbox', { name: 'Довжина правого крила, мм' })
  const left = page.getByRole('textbox', { name: 'Довжина лівого крила, мм' })
  const x = page.getByRole('textbox', { name: 'X, мм' })
  const z = page.getByRole('textbox', { name: 'Z, мм' })
  await expect(page.getByRole('button', { name: 'Грань +X', exact: true })).toHaveAttribute('aria-disabled', 'false')
  await point(0.74, 0.46, -0.41)
  await page.mouse.down()
  await point(0.86, 0.46, -0.41)
  await expect(right).toHaveValue('1520')
  await page.mouse.up()
  await expect(x).toHaveValue('60')

  await expect(page.getByRole('button', { name: 'Грань +Z', exact: true })).toHaveAttribute('aria-disabled', 'false')
  await point(-0.45, 0.46, 0.7)
  await page.mouse.down()
  await point(-0.45, 0.46, 0.78)
  await expect(left).toHaveValue('1400')
  await page.mouse.up()
  await expect(z).toHaveValue('40')
  expect(await resizeHistory(page)).toEqual({ undoEntries: 3, preview: false })
  await cushion.click()
  await expect(thickness).toHaveValue('76')
})

test('adds a corner bench from search and retains independent edited units through save and reuse', async ({ page }) => {
  await page.goto('/')
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  const catalog = page.getByRole('region', { name: 'Користувацькі шаблони' })
  const search = page.getByRole('searchbox', { name: 'Пошук шаблонів' })
  const card = page.getByRole('button', { name: 'Створити кутову лавку' })
  const unit = tree.getByRole('button', { name: 'Кутова лавка', exact: true })
  await search.fill(' КУТОВА  ЛАВКА ')
  await expect(page.getByRole('button', { name: 'Створити тумбочку' })).toBeHidden()
  await expect(page.getByRole('spinbutton', { name: 'Ширина тумбочки, мм' })).toBeHidden()
  await expect(card).toHaveAccessibleDescription('1320 × 1400 × 950 мм')
  await card.click()
  await expect(unit).toHaveAttribute('aria-pressed', 'true')
  const initial = (await downloadProject(page)).project
  expect(initial.units).toHaveLength(1)
  expect(initial.looseParts).toEqual([])
  const [stock] = initial.units
  expect(stock.parts.map(({ role }) => role)).toEqual([
    'seat-base-corner', 'seat-base-right', 'seat-base-left', 'seat-cushion-corner', 'seat-cushion-right', 'seat-cushion-left',
    'back-panel-corner-right', 'back-panel-corner-left', 'back-panel-right', 'back-panel-left',
    'back-cushion-corner-right', 'back-cushion-corner-left', 'back-cushion-right', 'back-cushion-left',
    'rear-right', 'rear-left', 'front-right', 'front-left', 'end-right', 'end-left',
    'intermediate-right', 'intermediate-left', 'plinth-right', 'plinth-left',
  ])
  const seatBounds = stock.parts.filter(({ role }) => role.startsWith('seat-')).map(getFinishedPartBounds)
  for (const [index, first] of seatBounds.entries()) {
    for (const second of seatBounds.slice(index + 1)) {
      expect((['x', 'y', 'z'] as const).every((axis) => (
        Math.min(first.max[axis], second.max[axis]) > Math.max(first.min[axis], second.min[axis])
      ))).toBe(false)
    }
  }

  const setNumber = async (name: string, value: string) => {
    const field = page.getByRole('textbox', { name, exact: true })
    await field.fill(value)
    await field.press('Enter')
    await expect(field).toHaveValue(value)
  }
  await setNumber('Довжина лівого крила, мм', '1450')
  await setNumber('Довжина правого крила, мм', '1540')
  await setNumber('Висота сидіння, мм', '535')
  await setNumber('Загальна висота, мм', '1030')
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Загальна висота, мм' })).toHaveValue('950')
  await page.getByRole('button', { name: 'Повторити', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Загальна висота, мм' })).toHaveValue('1030')

  const cushion = tree.getByRole('button', { name: 'Кутова подушка сидіння', exact: true })
  await cushion.click()
  await page.getByRole('button', { name: 'Розмір', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Грань +Y', exact: true })).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('button', { name: 'Грань +X', exact: true })).toHaveAttribute('aria-disabled', 'false')
  await expect(page.getByRole('combobox', { name: 'Матеріал' })).toHaveValue('fabric-light')
  await setNumber('Висота (товщина), мм', '84.5')
  await page.getByRole('button', { name: 'Специфікація' }).click()
  const partsList = page.getByRole('dialog', { name: 'Специфікація деталей' })
  await expect(partsList.getByRole('row', { name: /Кутова подушка сидіння/ })).toContainText('Світла тканина')
  await partsList.getByRole('button', { name: 'Закрити' }).click()

  await unit.click()
  await page.getByRole('button', { name: 'Дублювати', exact: true }).click()
  const saved = await downloadProject(page)
  const [edited, duplicate] = saved.project.units
  const withoutIds = (parts: typeof edited.parts) => parts.map((part) => ({ ...part, id: undefined }))
  expect(edited.params).toMatchObject({ leftLength: 1450, rightLength: 1540, seatHeight: 535, totalHeight: 1030 })
  expect(edited.parts.find(({ role }) => role === 'seat-cushion-corner')?.dimensions.height).toBe(84.5)
  expect(duplicate.params).toEqual(edited.params)
  expect(withoutIds(duplicate.parts)).toEqual(withoutIds(edited.parts))
  expect(duplicate.position).not.toEqual(edited.position)

  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(saved.path)
  await unit.click()
  expect((await downloadProject(page)).project).toEqual(saved.project)
  await page.getByRole('button', { name: 'Зберегти як шаблон' }).click()
  const dialog = page.getByRole('dialog', { name: 'Зберегти шаблон' })
  const name = dialog.getByRole('textbox', { name: 'Назва шаблону' })
  const save = dialog.getByRole('button', { name: 'Зберегти шаблон' })
  await name.fill('КУТОВА ЛАВКА')
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('Вбудований шаблон')
  await name.fill('Лавка для кухні')
  await save.click()
  await catalog.getByRole('button', { name: 'Додати шаблон «Лавка для кухні»' }).click()
  await expect(tree.getByRole('button', { name: 'Лавка для кухні', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(card).toHaveAccessibleDescription('1320 × 1400 × 950 мм')
  await expect(page.getByRole('button', { name: 'Дії шаблону «Кутова лавка»' })).toHaveCount(0)
  await card.click()
  const reused = (await downloadProject(page)).project
  expect(reused.units.slice(0, 2)).toEqual(saved.project.units)
  const [custom, fresh] = reused.units.slice(2)
  expect(custom.params).toEqual(edited.params)
  expect(withoutIds(custom.parts)).toEqual(withoutIds(edited.parts))
  expect(fresh.params).toEqual(stock.params)
  expect(withoutIds(fresh.parts)).toEqual(withoutIds(stock.parts))
  const ids = reused.units.flatMap(({ id, parts }) => [id, ...parts.map((part) => part.id)])
  expect(new Set(ids).size).toBe(ids.length)
})

test('restores fabric and retains a selected corner bench part copy through resize and save/open', async ({ page }) => {
  await page.goto('/')
  const tree = page.getByRole('region', { name: 'Об’єкти проєкту' })
  const unit = tree.getByRole('button', { name: 'Кутова лавка', exact: true })
  const cushion = tree.getByRole('button', { name: 'Кутова подушка сидіння', exact: true })
  const material = page.getByRole('combobox', { name: 'Матеріал' })
  await page.getByRole('button', { name: 'Створити кутову лавку' }).click()
  await cushion.click()
  const thickness = page.getByRole('textbox', { name: 'Висота (товщина), мм' })
  await thickness.fill('84')
  await thickness.press('Enter')
  await material.selectOption('plywood-18')
  const plywood = await downloadProject(page)

  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(plywood.path)
  await cushion.click()
  await expect(material).toHaveValue('plywood-18')
  await expect(material.getByRole('option', { name: 'Світла тканина' })).toHaveCount(1)
  await material.selectOption('fabric-light')
  await page.getByRole('button', { name: 'Дублювати деталь' }).click()
  const copy = tree.getByRole('button', { name: 'Кутова подушка сидіння (копія)', exact: true })
  await expect(copy).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(copy).toHaveCount(0)
  await expect(cushion).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Повторити', exact: true }).click()
  await expect(copy).toHaveAttribute('aria-pressed', 'true')

  await unit.click()
  const seatHeight = page.getByRole('textbox', { name: 'Висота сидіння, мм', exact: true })
  await seatHeight.fill('520')
  await seatHeight.press('Enter')
  const saved = await downloadProject(page)
  const [bench] = saved.project.units
  const original = bench.parts.find(({ role }) => role === 'seat-cushion-corner')!
  const duplicate = bench.parts.at(-1)!
  expect(bench.params.seatHeight).toBe(520)
  expect(original).toMatchObject({ dimensions: { height: 84 }, material: { id: 'fabric-light', thickness: 84 } })
  expect(getFinishedPartBounds(original)).toMatchObject({ min: { y: 436 }, max: { y: 520 } })
  const base = bench.parts.find(({ role }) => role === 'seat-base-corner')!
  expect(getFinishedPartBounds(base).max.y).toBe(436)
  expect(duplicate).toMatchObject({ dimensions: original.dimensions, material: original.material, role: expect.stringMatching(/^custom-/) })
  expect(duplicate.id).not.toBe(original.id)
  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(saved.path)
  await copy.click()
  await expect(material).toHaveValue('fabric-light')
  await expect(thickness).toHaveValue('84')
  expect((await downloadProject(page)).project).toEqual(saved.project)
})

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
