import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { unzipSync, zipSync } from 'fflate'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==', 'base64')

test('applies a custom texture and reopens it from a ZIP project', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  await page.getByRole('combobox', { name: 'Текстура' }).selectOption('oak-grain')
  await expect(page.getByRole('img', { name: 'Перегляд текстури' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible()

  await page.getByLabel('Файл текстури').setInputFiles({ name: 'wood.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByRole('combobox', { name: 'Текстура' })).toHaveValue('custom')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('Новий проєкт.zip')
  const archive = await readFile(await download.path())

  await page.getByRole('button', { name: 'Новий проєкт' }).click()
  await expect(page.getByRole('combobox', { name: 'Текстура' })).toHaveCount(0)
  await page.locator('input[type="file"][accept*=".zip"]').setInputFiles({ name: 'project.zip', mimeType: 'application/zip', buffer: archive })
  await page.getByRole('button', { name: 'Дошка', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Текстура' })).toHaveValue('custom')
  await expect(page.getByRole('img', { name: 'Перегляд текстури' })).toBeVisible()
})

test('still opens a legacy JSON project', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
    name: 'old.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, name: 'Старий проєкт', parts: [] })),
  })
  await expect(page.locator('.brand small')).toHaveText('Старий проєкт')
})

test('does not replace the project with an archive containing a truncated image', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  await page.getByLabel('Файл текстури').setInputFiles({ name: 'wood.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByRole('combobox', { name: 'Текстура' })).toHaveValue('custom')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  const files = unzipSync(await readFile(await (await pending).path()))
  const path = Object.keys(files).find((name) => name.startsWith('textures/'))!
  files[path] = files[path].subarray(0, 24)
  const damaged = zipSync(files)

  await page.locator('input[type="file"][accept*=".zip"]').setInputFiles({ name: 'damaged.zip', mimeType: 'application/zip', buffer: Buffer.from(damaged) })
  await expect(page.getByRole('alert')).toContainText('зображення')
  await expect(page.getByRole('combobox', { name: 'Текстура' })).toHaveValue('custom')
})
