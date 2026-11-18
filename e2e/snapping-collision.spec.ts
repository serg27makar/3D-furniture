import { expect, test, type Page } from '@playwright/test'
import { PerspectiveCamera, Vector3 } from 'three'
import { addUnit } from '../src/domain/units'
import { at, board, project, supportedBoardProject, unit } from '../src/test/placementFixtures'

async function openProject(page: Page, scene: ReturnType<typeof project>) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'placement.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)),
  })
  const canvas = page.locator('.scene canvas')
  await expect.poll(() => canvas.evaluate((element) => {
    const scene = element.closest('.scene')!
    return element.clientWidth === scene.clientWidth && element.clientHeight === scene.clientHeight
  })).toBe(true)
  const bounds = (await canvas.boundingBox())!
  const camera = new PerspectiveCamera(42, bounds.width / bounds.height, 0.1, 1000)
  camera.position.set(1.8, 1.4, 2.2)
  camera.lookAt(0, 0.45, 0)
  camera.updateMatrixWorld()
  const toScreen = (x: number, y: number, z: number) => {
    const point = new Vector3(x, y, z).project(camera)
    return { x: bounds.x + (point.x + 1) * bounds.width / 2, y: bounds.y + (1 - point.y) * bounds.height / 2 }
  }
  return {
    move: async (x: number, y: number, z: number, steps = 5) => {
      const point = toScreen(x, y, z)
      await page.mouse.move(point.x, point.y, { steps })
    },
    painted: async (color: [number, number, number], x: number, y: number, z: number, radius: number) => {
      const center = toScreen(x, y, z)
      const image = await page.screenshot({
        clip: { x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius },
        style: '.snap-feedback-label { visibility: hidden }',
      })
      return page.evaluate(async ({ png, color }) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        let count = 0
        for (let i = 0; i < data.length; i += 4) {
          if (color.every((channel, index) => Math.abs(data[i + index] - channel) < 12)) count += 1
        }
        return count
      }, { png: image.toString('base64'), color })
    },
  }
}

function selectBoard(page: Page, name: string) {
  return page.getByRole('region', { name: 'Об’єкти проєкту' }).getByRole('button', { name, exact: true }).click()
}

test('shows a real face capture, grid near miss and committed interference under the pointer', async ({ page }) => {
  const moving = board('Moving panel', at(0, 450, 0), 200, 60, 200)
  const target = board('Target panel', at(303, 450, 0), 100, 100, 200)
  const viewport = await openProject(page, project([moving, target]))
  await selectBoard(page, moving.name)
  const x = page.getByLabel('X, мм', { exact: true })
  const snap = page.getByRole('button', { name: 'Прив’язка граней' })
  await viewport.move(0.26, 0.45, 0)
  await page.mouse.down()
  await viewport.move(0.39, 0.45, 0)
  await expect(x).toHaveValue('130')
  await expect(page.getByText('Впритул', { exact: true })).toBeHidden()
  await viewport.move(0.405, 0.45, 0)
  await expect(x).toHaveValue('153')
  await expect(page.getByText('Впритул', { exact: true })).toBeVisible()
  await expect.poll(() => viewport.painted([103, 230, 165], 0.253, 0.48, 0.085, 8)).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(x).toHaveValue('0')
  await expect(page.getByText('Впритул', { exact: true })).toBeHidden()

  await expect(snap).toHaveAttribute('aria-pressed', 'true')
  await snap.press('Space')
  await expect(snap).toHaveAttribute('aria-pressed', 'false')
  await viewport.move(0.26, 0.45, 0)
  await page.mouse.down()
  await viewport.move(0.403, 0.45, 0)
  await expect(x).toHaveValue('140')
  await expect(page.getByText('Зазор 13 мм', { exact: true })).toBeVisible()
  await expect.poll(() => viewport.painted([244, 211, 94], 0.247, 0.45, 0, 4)).toBeGreaterThan(0)

  await viewport.move(0.47, 0.45, 0)
  await expect(x).toHaveValue('210')
  await expect(page.getByText('Перетин 57 мм', { exact: true })).toBeVisible()
  await expect.poll(() => viewport.painted([255, 94, 116], 0.31, 0.48, 0.085, 9)).toBeGreaterThan(0)
  await page.mouse.up()
  await expect(page.getByRole('status').filter({ hasText: 'Перетин 57 мм' })).toBeVisible()
  await expect.poll(() => viewport.painted([255, 94, 116], 0.31, 0.48, 0.085, 9)).toBeGreaterThan(0)
  await selectBoard(page, target.name)
  await expect(page.getByRole('status').filter({ hasText: 'Перетин 57 мм' })).toBeVisible()
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Перетин' })).toBeHidden()
  await expect(x).toHaveValue('0')
})

test('places a loose board in an empty cabinet compartment without a collision warning', async ({ page }) => {
  const loose = board('Compartment board', at(0, 200, 0), 100, 40, 100)
  const viewport = await openProject(page, addUnit(project([loose]), 'cabinet'))
  await selectBoard(page, loose.name)
  await viewport.move(0.26, 0.2, 0)
  await page.mouse.down()
  await viewport.move(0.39, 0.2, 0)
  const x = page.getByLabel('X, мм', { exact: true })
  await expect(x).toHaveValue('130')
  await expect(page.getByText(/Перетин .* мм/)).toBeHidden()
  await page.mouse.up()
  await expect(x).toHaveValue('130')
  await expect(page.getByText(/Перетин .* мм/)).toBeHidden()
})

test('corrects the released interference on request and undoes and redoes the exact placement', async ({ page }) => {
  const moving = board('Moving panel', at(0, 450, 0), 200, 60, 200)
  const target = board('Target panel', at(303, 450, 0), 100, 100, 200)
  const viewport = await openProject(page, project([moving, target]))
  await selectBoard(page, moving.name)
  await viewport.move(0.26, 0.45, 0)
  await page.mouse.down()
  await viewport.move(0.47, 0.45, 0)
  await page.mouse.up()

  const x = page.getByLabel('X, мм', { exact: true })
  const action = page.getByRole('button', { name: 'Виправити автоматично' })
  await expect(x).toHaveValue('210')
  await expect(action).toBeVisible()
  await action.click()
  await expect(x).toHaveValue('153')
  await expect(page.getByRole('status').filter({ hasText: 'Положення виправлено' })).toBeVisible()
  await expect(page.getByText(/Перетин .* мм/)).toBeHidden()

  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(x).toHaveValue('210')
  await expect(action).toBeVisible()
  await page.getByRole('button', { name: 'Повторити', exact: true }).click()
  await expect(x).toHaveValue('153')
  await expect(action).toBeHidden()
})

test('keeps the released transform and leaves the editor usable when correction is unavailable', async ({ page }) => {
  const moving = board('Moving panel', at(0, 450, 0), 200, 60, 200)
  const target = board('Blocking panel', at(300, 450, 0), 1400, 1200, 1200)
  const viewport = await openProject(page, project([moving, target]))
  await selectBoard(page, moving.name)
  await viewport.move(0.26, 0.45, 0)
  await page.mouse.down()
  await viewport.move(0.56, 0.45, 0)
  await page.mouse.up()

  const x = page.getByLabel('X, мм', { exact: true })
  await expect(x).toHaveValue('300')
  await page.getByRole('button', { name: 'Виправити автоматично' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Безпечне автоматичне положення не знайдено' })).toBeVisible()
  await expect(x).toHaveValue('300')
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(x).toHaveValue('0')
})

test('keeps a held correction press tied to its warning when the focused property commits on blur', async ({ page }) => {
  const first = board('A', at(0, 300, 0), 100, 60, 200)
  const stopA = board('Stop A', at(150, 300, 0), 100, 100, 200)
  const second = board('B', at(0, 600, 0), 100, 60, 200)
  const stopB = board('Stop B', at(163, 600, 0), 100, 100, 200)
  const viewport = await openProject(page, project([first, stopA, second, stopB]))
  for (const part of [first, second]) {
    await selectBoard(page, part.name)
    const y = part.localPosition.y / 1000
    await viewport.move(0.26, y, 0)
    await page.mouse.down()
    await viewport.move(0.34, y, 0)
    await page.mouse.up()
  }

  const snapshot = () => page.evaluate(async (moduleUrl) => {
    const { project, history, collisionSelections } = (await import(moduleUrl) as typeof import('../src/editor/store')).useEditorStore.getState()
    return {
      x: project.looseParts.map((part) => part.localPosition.x),
      undoEntries: history.undoStack.length,
      warnings: collisionSelections.map((entry) => entry.type === 'part' && entry.partId),
    }
  }, '/src/editor/store.ts')
  const action = page.getByRole('button', { name: 'Виправити автоматично' })
  const status = page.getByRole('status')
  await expect(status).toHaveText('Перетин 17 мм')
  expect(await snapshot()).toEqual({ x: [80, 150, 80, 163], undoEntries: 2, warnings: ['B', 'A'] })

  await selectBoard(page, stopB.name)
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  await page.getByLabel('X, мм', { exact: true }).fill('400')
  const box = (await action.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(status).toHaveText('Перетин 30 мм')
  expect(await snapshot()).toEqual({ x: [80, 150, 80, 400], undoEntries: 3, warnings: ['A'] })
  await page.mouse.up()

  await expect(status).toContainText('Цей перетин уже не актуальний')
  expect(await snapshot()).toEqual({ x: [80, 150, 80, 400], undoEntries: 3, warnings: ['A'] })
  await action.press('Space')
  await expect(status).toHaveText('Положення виправлено')
  expect(await snapshot()).toEqual({ x: [50, 150, 80, 400], undoEntries: 4, warnings: [] })
})

test('outlines the captured stop while the moving board still touches a larger support', async ({ page }) => {
  const moving = board('Sliding board', at(0, 450, 0), 200, 100, 200)
  const support = board('Wide support', at(0, 350, 0), 1000, 100, 300)
  const stop = board('Narrow stop', at(303, 475, 0), 100, 50, 100)
  const viewport = await openProject(page, project([moving, support, stop]))
  await selectBoard(page, moving.name)
  await viewport.move(0.26, 0.45, 0)
  await page.mouse.down()
  await viewport.move(0.405, 0.45, 0)
  await expect(page.getByLabel('X, мм', { exact: true })).toHaveValue('153')
  await expect(page.getByText('Впритул', { exact: true })).toBeVisible()
  const green: [number, number, number] = [103, 230, 165]
  await expect.poll(() => viewport.painted(green, 0.253, 0.5, 0.045, 5)).toBeGreaterThan(0)
  expect(await viewport.painted(green, 0.07, 0.4, 0.1, 5)).toBe(0)
  await page.mouse.up()
})

test('shows the foreign gap while an XY drag preserves its sibling support contact', async ({ page }) => {
  const viewport = await openProject(page, supportedBoardProject())
  await selectBoard(page, 'Sliding board')
  await viewport.move(0.08, 0.539, 0.009)
  await page.mouse.down()
  await viewport.move(0.1, 0.539, 0.009)
  await expect(page.getByLabel('X, мм', { exact: true })).toHaveValue('20')
  await expect(page.getByLabel('Y, мм', { exact: true })).toHaveValue('459')
  await expect(page.getByLabel('Z, мм', { exact: true })).toHaveValue('9')
  await expect(page.getByText('Зазор 13 мм', { exact: true })).toBeVisible()
  await expect(page.getByText('Впритул', { exact: true })).toBeHidden()
  await expect.poll(() => viewport.painted([244, 211, 94], 0.02, 0.459, 0.1155, 4)).toBeGreaterThan(0)
  await page.mouse.up()
})

test('captures the stop during an XY drag that keeps the sibling support height', async ({ page }) => {
  const moving = board('Sliding board', at(0, 459, 9), 200, 100, 200)
  const support = board('Sibling support', at(0, 359, 9), 1000, 100, 300)
  const stop = board('Foreign stop', at(173, 484, 9), 100, 50, 100)
  const viewport = await openProject(page, project([stop], [unit('Cabinet', at(0, 0, 0), [moving, support])]))
  await selectBoard(page, moving.name)
  const x = page.getByLabel('X, мм', { exact: true })
  const contact = page.getByText('Впритул', { exact: true })
  await viewport.move(0.08, 0.539, 0.009)
  await page.mouse.down()
  await viewport.move(0.098, 0.539, 0.009)
  await expect(x).toHaveValue('23')
  await expect(page.getByLabel('Y, мм', { exact: true })).toHaveValue('459')
  await expect(contact).toBeVisible()
  await expect.poll(() => viewport.painted([103, 230, 165], 0.123, 0.484, 0.009, 18)).toBeGreaterThan(0)
  await page.mouse.up()
  await expect(x).toHaveValue('23')
  await expect(contact).toBeHidden()
})

test('reports interference after an X drag returns to the original position', async ({ page }) => {
  const moving = board('Moving panel', at(218, 450, 0), 200, 80, 200)
  const target = board('Target panel', at(303, 450, 0), 100, 100, 200)
  const viewport = await openProject(page, project([moving, target]))
  await selectBoard(page, moving.name)
  await page.getByRole('button', { name: 'Прив’язка граней' }).click()
  const x = page.getByLabel('X, мм', { exact: true })
  const action = page.getByRole('button', { name: 'Виправити автоматично' })
  const undo = page.getByRole('button', { name: 'Скасувати', exact: true })

  await viewport.move(0.478, 0.45, 0)
  await page.mouse.down()
  await page.mouse.up()
  await expect(action).toBeHidden()
  await expect(undo).toBeDisabled()

  const returnToStart = async () => {
    await viewport.move(0.478, 0.45, 0)
    await page.mouse.down()
    await viewport.move(0.378, 0.45, 0)
    await expect(x).toHaveValue('118')
    await viewport.move(0.448, 0.45, 0)
    await expect(x).toHaveValue('188')
    await expect(page.getByText('Перетин 35 мм', { exact: true })).toBeVisible()
    await viewport.move(0.478, 0.45, 0)
    await expect(x).toHaveValue('218')
  }

  await returnToStart()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(action).toBeHidden()
  await expect(undo).toBeDisabled()

  await returnToStart()
  await expect(page.getByText('Перетин 65 мм', { exact: true })).toBeVisible()
  await page.mouse.up()
  const warning = page.getByRole('status').filter({ hasText: 'Перетин 65 мм' })
  await expect(warning).toBeVisible()
  await expect(action).toBeVisible()
  await expect(undo).toBeDisabled()
  await expect.poll(() => viewport.painted([255, 94, 116], 0.31, 0.49, 0.085, 9)).toBeGreaterThan(0)

  await returnToStart()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(warning).toBeVisible()
  await expect(action).toBeVisible()
  await expect(undo).toBeDisabled()
})

test('retains an off-grid face resize and its contact when the pointer overshoots', async ({ page }) => {
  const moving = board('Moving panel', at(0, 450, 0), 200, 60, 200)
  const target = board('Target panel', at(303, 450, 0), 100, 100, 200)
  const viewport = await openProject(page, project([moving, target]))
  await selectBoard(page, moving.name)
  await page.getByRole('button', { name: 'Розмір', exact: true }).click()
  const grip = page.getByRole('button', { name: 'Грань +X', exact: true })
  const width = page.getByLabel('Ширина, мм', { exact: true })
  const contact = page.getByText('Впритул', { exact: true })
  await expect(grip).toBeVisible()
  await viewport.move(0.14, 0.45, 0)
  await page.mouse.down()
  await viewport.move(0.282, 0.45, 0)
  await expect(width).toHaveValue('353')
  await expect(contact).toBeVisible()
  await viewport.move(-0.08, 0.45, 0, 1)
  await expect(width).toHaveValue('353')
  await expect(contact).toBeVisible()
  await page.mouse.up()
  await expect(width).toHaveValue('353')
  await expect(contact).toBeHidden()
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(width).toHaveValue('200')
})
