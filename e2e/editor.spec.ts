import { expect, test } from '@playwright/test'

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
