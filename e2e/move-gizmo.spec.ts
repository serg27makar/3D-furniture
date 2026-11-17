import { expect, test, type Page } from '@playwright/test'
import { PerspectiveCamera, Vector3 } from 'three'

async function projectedPointer(page: Page) {
  const viewport = page.locator('.scene canvas')
  await expect.poll(() => viewport.evaluate((element) => {
    const scene = element.closest('.scene')!
    return element.clientWidth === scene.clientWidth && element.clientHeight === scene.clientHeight
  })).toBe(true)
  const canvas = await viewport.boundingBox()
  if (!canvas) throw new Error('The viewport canvas is missing')
  const camera = new PerspectiveCamera(42, canvas.width / canvas.height, 0.1, 1000)
  camera.position.set(1.8, 1.4, 2.2)
  camera.lookAt(0, 0.45, 0)
  camera.updateMatrixWorld()
  return async (worldX: number, worldY: number, worldZ: number, steps = 1) => {
    const point = new Vector3(worldX, worldY, worldZ).project(camera)
    await page.mouse.move(canvas.x + (point.x + 1) * canvas.width / 2,
      canvas.y + (1 - point.y) * canvas.height / 2, { steps })
  }
}

function readHistory(page: Page) {
  return page.evaluate(async (moduleUrl) => {
    const { useEditorStore } = await import(moduleUrl) as typeof import('../src/editor/store')
    const { history, preview } = useEditorStore.getState()
    return { undoEntries: history.undoStack.length, preview: preview !== null }
  }, '/src/editor/store.ts')
}

async function grabCabinetXAxis(page: Page, movePointer: Awaited<ReturnType<typeof projectedPointer>>, handleX: number) {
  await movePointer(handleX, 0.45, 0)
  await page.mouse.down()
  expect((await readHistory(page)).preview).toBe(true)
}

test('drags a cabinet on an axis and a local part on a plane', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  const cabinet = page.getByRole('button', { name: 'Тумбочка', exact: true })
  await cabinet.click()
  const x = page.getByLabel('X, мм', { exact: true })
  const y = page.getByLabel('Y, мм', { exact: true })
  const z = page.getByLabel('Z, мм', { exact: true })
  await expect(x).toHaveValue('0')

  const movePointer = await projectedPointer(page)

  await grabCabinetXAxis(page, movePointer, 0.26)
  await movePointer(0.38, 0.45, 0, 6)
  await expect(x).toHaveValue('120')
  await page.mouse.up()
  await expect(cabinet).toHaveAttribute('aria-pressed', 'true')
  await expect(y).toHaveValue('0')
  await expect(z).toHaveValue('0')
  await expect(page.getByLabel('Товщина плити, мм', { exact: true })).toHaveValue('18')

  const shelf = page.getByRole('button', { name: 'Полиця 1', exact: true }).first()
  await shelf.click()
  await expect(y).toHaveValue('459')
  await movePointer(0.12, 0.719, 0.009)
  await page.mouse.down()
  await movePointer(0.12, 0.819, 0.009, 6)
  await expect(y).toHaveValue('559')
  await page.keyboard.press('Escape')
  await expect(y).toHaveValue('459')
  await movePointer(0.12, 0.879, 0.009, 6)
  await page.mouse.up()
  await expect(y).toHaveValue('459')
  await expect(shelf).toHaveAttribute('aria-pressed', 'true')

  await movePointer(0.12, 0.719, 0.009)
  await page.mouse.down()
  await movePointer(0.12, 0.819, 0.009, 6)
  await expect(y).toHaveValue('559')
  await page.getByRole('button', { name: 'Розмір', exact: true }).press('Enter')
  await expect(y).toHaveValue('459')
  await page.mouse.up()
  await expect(shelf).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('w')
  await expect(page.getByRole('button', { name: 'Переміщення', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await movePointer(0.2, 0.539, 0.009)
  await page.mouse.down()
  await movePointer(0.24, 0.609, 0.009, 6)
  await page.mouse.up()
  await expect(x).toHaveValue('40')
  await expect(y).toHaveValue('529')
  await expect(z).toHaveValue('9')
  await expect(shelf).toHaveAttribute('aria-pressed', 'true')

  await cabinet.click()
  await expect(x).toHaveValue('120')
})

test('releasing the initiating button commits once even while the right button stays down', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  const x = page.getByLabel('X, мм', { exact: true })
  await expect(x).toHaveValue('0')
  const { undoEntries } = await readHistory(page)
  const movePointer = await projectedPointer(page)

  await grabCabinetXAxis(page, movePointer, 0.26)
  await movePointer(0.38, 0.45, 0, 6)
  await expect(x).toHaveValue('120')
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'left' })
  await expect.poll(() => readHistory(page)).toEqual({ undoEntries: undoEntries + 1, preview: false })
  await movePointer(0.47, 0.45, 0, 4)
  await page.mouse.up({ button: 'right' })
  await page.keyboard.press('Escape')
  await expect(x).toHaveValue('120')
  expect(await readHistory(page)).toEqual({ undoEntries: undoEntries + 1, preview: false })

  await grabCabinetXAxis(page, movePointer, 0.38)
  await movePointer(0.45, 0.45, 0, 4)
  await page.mouse.up()
  await expect(x).toHaveValue('190')
  expect(await readHistory(page)).toEqual({ undoEntries: undoEntries + 2, preview: false })

  const canvas = page.locator('.scene canvas')
  const bounds = await canvas.boundingBox()
  if (!bounds) throw new Error('The viewport canvas is missing')
  const orbitX = bounds.x + bounds.width * 0.8
  const orbitY = bounds.y + bounds.height * 0.5
  await page.mouse.move(orbitX, orbitY)
  const beforeOrbit = await canvas.screenshot()
  await page.mouse.down()
  await page.mouse.move(orbitX + 50, orbitY + 25, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => beforeOrbit.equals(await canvas.screenshot())).toBe(false)
  await expect(x).toHaveValue('190')
})

for (const interruption of ['lost capture', 'pointer cancel', 'window blur'] as const) {
  test(`cancels an owned drag after ${interruption} and accepts the next drag`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Створити тумбочку' }).click()
    const x = page.getByLabel('X, мм', { exact: true })
    await expect(x).toHaveValue('0')
    const { undoEntries } = await readHistory(page)
    const movePointer = await projectedPointer(page)
    const canvas = page.locator('.scene canvas')

    await grabCabinetXAxis(page, movePointer, 0.26)
    await movePointer(0.38, 0.45, 0, 6)
    await expect(x).toHaveValue('120')
    if (interruption === 'lost capture') {
      await canvas.evaluate((element) => element.releasePointerCapture(1))
      await movePointer(0.4, 0.45, 0)
    } else if (interruption === 'pointer cancel') {
      await canvas.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true })
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    }
    await expect(x).toHaveValue('0')
    await movePointer(0.47, 0.45, 0, 4)
    await page.mouse.up()
    await expect(x).toHaveValue('0')
    expect(await readHistory(page)).toEqual({ undoEntries, preview: false })

    await grabCabinetXAxis(page, movePointer, 0.26)
    await movePointer(0.33, 0.45, 0, 4)
    await page.mouse.up()
    await expect(x).toHaveValue('70')
    expect(await readHistory(page)).toEqual({ undoEntries: undoEntries + 1, preview: false })
  })
}
