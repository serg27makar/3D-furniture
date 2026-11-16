import { expect, test } from '@playwright/test'

test('creates a cabinet, adds a shelf and edits a board', async ({ page }) => {
  await page.goto('/')
  const viewportHeight = page.viewportSize()!.height
  const workspaceBox = await page.locator('.workspace').boundingBox()
  const sceneBox = await page.locator('.scene').boundingBox()
  expect(Math.abs((workspaceBox!.y + workspaceBox!.height) - viewportHeight)).toBeLessThanOrEqual(1)
  expect(Math.abs((sceneBox!.y + sceneBox!.height) - viewportHeight)).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Додати полицю' }).click()
  await expect(page.getByText('Полиця 2')).toBeVisible()
  await page.getByRole('button', { name: 'Специфікація' }).click()
  await expect(page.getByRole('dialog')).toContainText('Специфікація деталей')
})
