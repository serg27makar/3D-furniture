import { describe, expect, it } from 'vitest'
import { getFinishedPartBounds } from '../edgeBanding'
import type { FurnitureUnit, PartV2 } from '../types'
import { cornerBenchDefaultParams, generateCornerBenchParts, resizeCornerBench, validateCornerBenchParams } from './cornerBench'

const axes = ['x', 'y', 'z'] as const

describe('corner bench geometry', () => {
  it('builds the centered 1400 × 1320 mm footprint with three full seat sections', () => {
    expect(cornerBenchDefaultParams).toEqual({
      leftLength: 1320, rightLength: 1400, depth: 500, seatHeight: 500, totalHeight: 950,
      legClearance: 220, plinthRecess: 330, panelThickness: 18, cushionThickness: 80, backThickness: 80,
    })
    const parts = generateCornerBenchParts(cornerBenchDefaultParams)
    const bounds = parts.map(getFinishedPartBounds)

    expect(axes.map((axis) => Math.min(...bounds.map(({ min }) => min[axis])))).toEqual([-700, 0, -660])
    expect(axes.map((axis) => Math.max(...bounds.map(({ max }) => max[axis])))).toEqual([700, 950, 660])
    expect(new Set(parts.map(({ role }) => role)).size).toBe(parts.length)

    for (const [section, width, depth, x, z] of [
      ['corner', 500, 500, -450, -410], ['right', 900, 500, 250, -410], ['left', 500, 820, -450, 250],
    ] as const) {
      expect(parts.find(({ role }) => role === `seat-base-${section}`)).toMatchObject({
        localPosition: { x, y: 411, z }, dimensions: { width, height: 18, depth }, thicknessAxis: 'y',
        material: { id: 'oak-board-18', thickness: 18 },
      })
      expect(parts.find(({ role }) => role === `seat-cushion-${section}`)).toMatchObject({
        localPosition: { x, y: 460, z }, dimensions: { width, height: 80, depth }, thicknessAxis: 'y',
      })
    }
  })

  it('gives each upholstered piece its own fabric and keeps the backs vertical', () => {
    const parts = generateCornerBenchParts(cornerBenchDefaultParams)
    const cushions = parts.filter(({ role }) => role.startsWith('seat-cushion-') || role.startsWith('back-cushion-'))
    const backs = parts.filter(({ kind }) => kind === 'back')
    expect(cushions.filter(({ role }) => role.startsWith('seat-cushion-'))).toHaveLength(3)
    expect(cushions.filter(({ role }) => role.startsWith('back-cushion-')).length).toBeGreaterThanOrEqual(3)
    expect(new Set(cushions.map(({ material }) => material)).size).toBe(cushions.length)
    expect(new Set(cushions.map(({ edgeBanding }) => edgeBanding.sides)).size).toBe(cushions.length)
    for (const cushion of cushions) {
      expect(cushion.material).toEqual({ id: 'fabric-light', name: 'Світла тканина', color: '#c9b9aa', thickness: 80 })
      expect(cushion.edgeBanding.sides).toEqual([])
      if (cushion.thicknessAxis === 'y') expect(getFinishedPartBounds(cushion).max.y).toBe(500)
    }
    for (const back of backs) {
      expect(back.thicknessAxis === 'x' || back.thicknessAxis === 'z').toBe(true)
      expect(getFinishedPartBounds(back)).toMatchObject({ min: { y: 500 }, max: { y: 950 } })
    }
  })

  it('meets the front clearance and plinth setback with non-intersecting stock pieces', () => {
    const parts = generateCornerBenchParts(cornerBenchDefaultParams)
    expect(getFinishedPartBounds(parts.find(({ role }) => role === 'front-right')!)).toMatchObject({
      min: { y: 220 }, max: { z: -160 },
    })
    expect(getFinishedPartBounds(parts.find(({ role }) => role === 'front-left')!)).toMatchObject({
      min: { y: 220 }, max: { x: -200 },
    })
    expect(getFinishedPartBounds(parts.find(({ role }) => role === 'plinth-right')!)).toMatchObject({
      min: { y: 0 }, max: { y: 220, z: -490 },
    })
    expect(getFinishedPartBounds(parts.find(({ role }) => role === 'plinth-left')!)).toMatchObject({
      min: { y: 0 }, max: { y: 220, x: -530 },
    })

    for (const [index, part] of parts.entries()) {
      const a = getFinishedPartBounds(part)
      for (const other of parts.slice(index + 1)) {
        const b = getFinishedPartBounds(other)
        const overlaps = axes.every((axis) => Math.min(a.max[axis], b.max[axis]) > Math.max(a.min[axis], b.min[axis]))
        expect(overlaps, `${part.role} and ${other.role}`).toBe(false)
      }
    }
  })
})

describe('corner bench parameter validation', () => {
  it.each([
    ['NaN length', { leftLength: NaN }],
    ['infinite depth', { depth: Infinity }],
    ['nonpositive panel thickness', { panelThickness: 0 }],
    ['nonpositive seat cushion thickness', { cushionThickness: -1 }],
    ['nonpositive back cushion thickness', { backThickness: 0 }],
    ['nonpositive leg clearance', { legClearance: 0 }],
    ['right arm without clearance for its supports', { rightLength: 536 }],
    ['left arm without clearance for its supports', { leftLength: 536 }],
    ['depth without clearance for the front and rear supports', { depth: 36, backThickness: 1, plinthRecess: 1 }],
    ['depth without clearance for corner back cushions', { depth: 98, plinthRecess: 50 }],
    ['seat height with no space above the leg clearance', { seatHeight: 318 }],
    ['back height with no space above the seat', { totalHeight: 500 }],
    ['negative plinth recess', { plinthRecess: -1 }],
    ['plinth extending past the rear edge', { plinthRecess: 483 }],
    ['arm length that collapses thickness at the end support', { rightLength: Number.MAX_VALUE }],
  ])('rejects %s', (_label, overrides) => {
    const params = { ...cornerBenchDefaultParams, ...overrides }
    expect(() => validateCornerBenchParams(params)).toThrow()
    expect(() => generateCornerBenchParts(params)).toThrow()
  })

  it('keeps stock areas positive and non-overlapping at the minimum whole-millimeter clearances', () => {
    const params = { ...cornerBenchDefaultParams, leftLength: 537, rightLength: 537, seatHeight: 319,
      totalHeight: 320, plinthRecess: 482 }
    expect(() => validateCornerBenchParams(params)).not.toThrow()
    const parts = generateCornerBenchParts(params)
    const bounds = parts.map(getFinishedPartBounds)
    for (const [index, box] of bounds.entries()) {
      expect(axes.every((axis) => box.min[axis] < box.max[axis])).toBe(true)
      for (const other of bounds.slice(index + 1)) {
        expect(axes.some((axis) => box.max[axis] <= other.min[axis] || other.max[axis] <= box.min[axis])).toBe(true)
      }
    }
  })
})

function createBench(): FurnitureUnit {
  return {
    id: 'bench', name: 'Кутова лавка', templateId: 'corner-bench', templateVersion: 1,
    position: { x: 0, y: 0, z: 0 }, params: { ...cornerBenchDefaultParams },
    parts: generateCornerBenchParts(cornerBenchDefaultParams).map((part) => ({ ...part, id: `bench-${part.role}` })),
  }
}

describe('resizeCornerBench', () => {
  it('regenerates retained stock geometry and preserves deleted stock, custom parts, and the source unit', () => {
    const unit = createBench()
    const rightCushion = unit.parts.find(({ role }) => role === 'seat-cushion-right')!
    rightCushion.localPosition.y = 470
    rightCushion.name = 'Права подушка на замовлення'
    rightCushion.material.color = '#334455'
    rightCushion.edgeBanding.sides.push('minU')
    const custom: PartV2 = {
      ...structuredClone(rightCushion), id: 'custom-cushion', role: 'custom-cushion',
      localPosition: { x: 300, y: 600, z: -300 },
      material: { id: 'fabric-dark', name: 'Темна тканина', color: '#123456', thickness: 80 },
      edgeBanding: { sides: ['maxU'], thickness: 2, includedInFinishedSize: true },
    }
    unit.parts = unit.parts.filter(({ role }) => role !== 'seat-base-corner').concat(custom)
    const before = structuredClone(unit)
    const params = {
      ...unit.params, leftLength: 1500, rightLength: 1600, depth: 520, seatHeight: 550, totalHeight: 1020,
      panelThickness: 20, cushionThickness: 90, backThickness: 75,
    }

    const resized = resizeCornerBench(unit, params)

    expect(resized.params).toEqual(params)
    expect(resized.params).not.toBe(params)
    expect(resized.parts.map(({ id, role }) => ({ id, role }))).toEqual(before.parts.map(({ id, role }) => ({ id, role })))
    expect(resized.parts.find(({ role }) => role === 'custom-cushion')).toEqual(custom)
    expect(resized.parts.find(({ role }) => role === 'seat-cushion-right')).toMatchObject({
      name: 'Права подушка на замовлення',
      dimensions: { width: 1080, height: 90, depth: 520 },
      localPosition: { x: 260, y: 505, z: -490 },
      material: { id: 'fabric-light', color: '#334455', thickness: 90 },
      edgeBanding: { sides: ['minU'] },
    })
    expect(resized.parts.find(({ role }) => role === 'intermediate-right')).toMatchObject({
      dimensions: { width: 20, height: 220, depth: 480 },
      localPosition: { x: 250, y: 330, z: -490 },
    })
    expect(resized.parts.find(({ role }) => role === 'back-cushion-left')).toMatchObject({
      dimensions: { width: 75, height: 470, depth: 980 },
      localPosition: { x: -742.5, y: 785, z: 260 },
    })
    expect(unit).toEqual(before)
  })

  it('rejects an otherwise finite resize that overflows at the unit position', () => {
    const unit = createBench()
    unit.position.y = 1e308
    const params = { ...unit.params, totalHeight: 1e308 }
    expect(() => validateCornerBenchParams(params)).not.toThrow()
    expect(() => resizeCornerBench(unit, params)).toThrow(/поза допустимим діапазоном/i)
  })
})
