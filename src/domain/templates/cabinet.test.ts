import { describe, expect, it } from 'vitest'
import { createCabinetTemplate, generateCabinetParts, validateCabinetParams } from './cabinet'

describe('createCabinetTemplate', () => {
  it('creates the default 800 × 900 × 420 cabinet with one shelf', () => {
    const project = createCabinetTemplate({ width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 })
    expect(project.parts).toHaveLength(7)
    expect(project.parts.find((part) => part.id === 'cabinet-top')?.dimensions.width).toBe(800)
    expect(project.parts.filter((part) => part.kind === 'shelf')).toHaveLength(1)
  })

  it('creates evenly spaced shelves', () => {
    const project = createCabinetTemplate({ width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 3 })
    const shelves = project.parts.filter((part) => part.kind === 'shelf')
    expect(shelves).toHaveLength(3)
    expect(shelves[0].position.y).toBeLessThan(shelves[1].position.y)
  })

  it('rejects a cabinet whose panels leave no inner space', () => {
    expect(() => createCabinetTemplate({ width: 30, height: 30, depth: 20, panelThickness: 18, shelfCount: 1 })).toThrow()
  })

  it('creates touching, non-intersecting structural clearances', () => {
    const project = createCabinetTemplate({ width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 })
    const left = project.parts.find((part) => part.id === 'cabinet-left')!
    const top = project.parts.find((part) => part.id === 'cabinet-top')!
    const back = project.parts.find((part) => part.id === 'cabinet-back')!
    const shelf = project.parts.find((part) => part.kind === 'shelf')!
    expect(left.position.y + left.dimensions.height / 2).toBe(top.position.y - top.dimensions.height / 2)
    expect(shelf.position.z - shelf.dimensions.depth / 2).toBe(back.position.z + back.dimensions.depth / 2)
  })
})

describe('generateCabinetParts', () => {
  it('rejects unsafe integer shelf counts during validation before generating parts', () => {
    expect(() => validateCabinetParams({ width: 800, height: 1e110, depth: 420, panelThickness: 18, shelfCount: 1e100 }))
      .toThrow(/полиц|полиць/i)
  })

  it('keeps shelf positions finite when a tall opening times the shelf index would overflow', () => {
    const parts = generateCabinetParts({ width: 800, height: 1e308, depth: 420, panelThickness: 18, shelfCount: 2 })
    const shelves = parts.filter((part) => part.kind === 'shelf')
    expect(shelves).toHaveLength(2)
    expect(shelves[0].localPosition.y / 1e308).toBeCloseTo(1 / 3)
    expect(shelves[1].localPosition.y / 1e308).toBeCloseTo(2 / 3)
  })
})
