import { describe, expect, it } from 'vitest'
import { createBoard } from '../editor/factories'
import { at, board } from '../test/placementFixtures'
import { getPartAppearance, getPartRenderLayout } from './partAppearance'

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

describe('banding mesh layout', () => {
  const part = board('board', at(100, 200, 300), 120, 18, 80)

  it('extends the finished outline and cuts corner pieces without overlap', () => {
    const layout = getPartRenderLayout({
      ...part, edgeBanding: { thickness: 2, sides: ['minU', 'maxV'], includedInFinishedSize: false },
    })
    expect(layout).toEqual({
      raw: { center: at(0, 0, 0), size: [120, 18, 80] },
      finished: { center: at(-1, 0, 1), size: [122, 18, 82] },
      strips: [
        { side: 'minU', center: at(-61, 0, 0), size: [2, 18, 80] },
        { side: 'maxV', center: at(-1, 0, 41), size: [122, 18, 2] },
      ],
    })
  })

  it('keeps the finished outline fixed and offsets the raw board within it', () => {
    const layout = getPartRenderLayout({
      ...part, thicknessAxis: 'z',
      edgeBanding: { thickness: 2, sides: ['maxU', 'minV'], includedInFinishedSize: true },
    })
    expect(layout).toEqual({
      raw: { center: at(-1, 1, 0), size: [118, 16, 80] },
      finished: { center: at(0, 0, 0), size: [120, 18, 80] },
      strips: [
        { side: 'maxU', center: at(59, 1, 0), size: [2, 16, 80] },
        { side: 'minV', center: at(0, -8, 0), size: [120, 2, 80] },
      ],
    })
  })
})
