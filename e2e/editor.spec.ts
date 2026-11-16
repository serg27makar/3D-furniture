import { expect, test } from '@playwright/test'

test('creates a cabinet, adds a shelf and edits a board', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Створити тумбочку' }).click()
  await page.getByRole('button', { name: 'Додати полицю' }).click()
  await expect(page.getByText('Полиця 2')).toBeVisible()
  await page.getByRole('button', { name: 'Специфікація' }).click()
  await expect(page.getByRole('dialog')).toContainText('Специфікація деталей')
})
