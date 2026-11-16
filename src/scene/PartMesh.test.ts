import { describe, expect, it } from 'vitest'
import { createBoard } from '../editor/factories'
import { getPartAppearance } from './partAppearance'

describe('getPartAppearance', () => {
  it('keeps the material color and adds a permanent dark outline', () => {
    const part = createBoard('board', 'Дошка')
    const normal = getPartAppearance(part, false)
    expect(normal.materialColor).toBe(part.material.color)
    expect(normal.edgeColor).toBe('#17120d')
    expect(normal.edgeScale).toBeGreaterThan(1)
  })

  it('uses restrained emphasis without replacing the selected part color', () => {
    const part = createBoard('board', 'Дошка')
    const selected = getPartAppearance(part, true)
    expect(selected.materialColor).toBe(part.material.color)
    expect(selected.emissiveIntensity).toBeGreaterThan(0)
    expect(selected.emissiveIntensity).toBeLessThanOrEqual(0.18)
    expect(selected.edgeColor).toBe('#17120d')
    expect(selected.edgeWidth).toBeGreaterThan(getPartAppearance(part, false).edgeWidth)
  })
})
