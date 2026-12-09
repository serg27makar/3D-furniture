import { expect, test } from '@playwright/test'
import { bandingOverflowFixtures, project } from '../src/test/placementFixtures'

test('bands a board with keyboard and numeric properties, then saves and reopens it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Додати дошку' }).click()
  const banding = page.getByRole('group', { name: 'Кромка' })
  const front = banding.getByRole('checkbox', { name: 'Передня', exact: true })
  const thickness = banding.getByRole('textbox', { name: 'Товщина кромки, мм' })
  const included = banding.getByRole('checkbox', { name: 'Розміри деталі вже враховують кромку' })
  await front.focus()
  await page.keyboard.press('Space')
  await expect(front).toBeChecked()
  await thickness.fill('2,5')
  await thickness.press('Enter')
  await expect(thickness).toHaveValue('2.5')

  const readSpec = async (finished: string, raw: string) => {
    await page.getByRole('button', { name: 'Специфікація' }).click()
    const dialog = page.getByRole('dialog')
    const row = dialog.getByRole('row', { name: /Дошка/ })
    const cells = row.getByRole('cell')
    await expect(cells.nth(1)).toHaveText(finished)
    await expect(cells.nth(2)).toHaveText(raw)
    await expect(cells.nth(4)).toHaveText('Передня')
    await expect(cells.nth(5)).toHaveText('2,5')
    await expect(dialog.getByText('Усього кромки — 800 мм')).toBeVisible()
    await dialog.getByRole('button', { name: 'Готово' }).click()
  }

  await readSpec('800 × 40 × 302,5', '800 × 40 × 300')
  await included.check()
  await readSpec('800 × 40 × 300', '800 × 40 × 297,5')
  await page.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await expect(included).not.toBeChecked()
  await page.getByRole('button', { name: 'Повторити', exact: true }).click()
  await expect(included).toBeChecked()

  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  const path = await (await saved).path()
  await page.reload()
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles(path)
  await page.getByRole('button', { name: 'Дошка', exact: true }).click()
  await expect(front).toBeChecked()
  await expect(included).toBeChecked()
  await expect(thickness).toHaveValue('2.5')
  await readSpec('800 × 40 × 300', '800 × 40 × 297,5')
})

for (const { name, initialProject, part, owner, invalidThickness } of bandingOverflowFixtures()) {
  test(`rejects an out-of-range banding edit and import for a ${name}`, async ({ page }) => {
    await page.goto('/')
    const file = page.locator('input[type=file][accept*=".zip"]')
    const upload = (saved: ReturnType<typeof project>) => file.setInputFiles({
      name: 'banding-range.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)),
    })
    await upload(initialProject)
    const row = page.getByRole('button', { name: part.name, exact: true })
    await row.click()
    const thickness = page.getByRole('textbox', { name: 'Товщина кромки, мм' })
    await thickness.fill(String(invalidThickness))
    await thickness.press('Enter')
    const alert = page.getByRole('alert')
    const undo = page.getByRole('button', { name: 'Скасувати', exact: true })
    await expect(alert).toBeVisible()
    await expect(thickness).toHaveValue('1')
    await expect(undo).toBeDisabled()

    await thickness.fill('2')
    await thickness.press('Enter')
    await expect(undo).toBeEnabled()
    const invalidPart = { ...part, edgeBanding: { ...part.edgeBanding, thickness: invalidThickness } }
    await upload(owner ? project([], [{ ...owner, parts: [invalidPart] }]) : project([invalidPart]))
    await expect(alert).toHaveText(/Файл має невідомий або пошкоджений формат/)
    await expect(thickness).toHaveValue('2')
    await expect(undo).toBeEnabled()
  })
}
