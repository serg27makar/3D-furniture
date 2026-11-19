import { describe, expect, it } from 'vitest'
import { analyzePlacement } from '../../geometry/relations'
import { getFinishedPartBounds } from '../edgeBanding'
import type { FurnitureUnit, PartV2 } from '../types'
import { resizeUnit } from '../units'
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

  it('rejects tall backs whose resolved lower faces lose the seat height', () => {
    const params = { ...cornerBenchDefaultParams, totalHeight: 1e19 }
    expect(() => generateCornerBenchParts(params)).toThrow(/поза допустимим діапазоном/i)
  })

  it('rejects a 1e9 mm back that loses the entire seat interface below 1e-9 mm', () => {
    const params = Object.fromEntries(Object.entries(cornerBenchDefaultParams)
      .map(([key, value]) => [key, value * 2 ** -40]))
    expect(() => generateCornerBenchParts({ ...params, totalHeight: 1e9 })).toThrow(/поза допустимим діапазоном/i)
  })

  it('allows decimal dimensions whose junction rounds to near-zero contact', () => {
    const params = {
      ...cornerBenchDefaultParams, leftLength: 1182.341, rightLength: 1182.24, depth: 591,
      seatHeight: 500.439, totalHeight: 950.762, plinthRecess: 330.198,
      panelThickness: 16.593, cushionThickness: 80.883, backThickness: 80.58,
    }
    const parts = generateCornerBenchParts(params)
    const corner = parts.find(({ role }) => role === 'seat-cushion-corner')!
    const right = parts.find(({ role }) => role === 'seat-cushion-right')!
    expect(getFinishedPartBounds(corner).max.x).toBeCloseTo(-0.12, 10)
    expect(getFinishedPartBounds(right).min.x).toBeCloseTo(-0.12, 10)
  })

  it.each([-600, -40, 0, 32, 900])('keeps non-intersecting fractional joints at scale 2^%s', (exponent) => {
    let seed = 8723
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const scale = 2 ** exponent
    for (let index = 0; index < 12; index += 1) {
      const variation = sample()
      const unscaled = {
        ...cornerBenchDefaultParams, seatHeight: 500 + variation, totalHeight: 950 + sample(),
        leftLength: 1320 + sample(), rightLength: 1182 + variation, depth: 591 + sample(),
        panelThickness: 18 - sample(), cushionThickness: 80 + sample(), backThickness: 80 - variation,
      }
      const params = Object.fromEntries(Object.entries(unscaled)
        .map(([key, value]) => [key, value * scale]))
      const parts = generateCornerBenchParts(params)
      const bounds = parts.map(getFinishedPartBounds)
      for (const [partIndex, a] of bounds.entries()) {
        expect(axes.every((axis) => Number.isFinite(a.min[axis]) && Number.isFinite(a.max[axis])
          && a.min[axis] < a.max[axis])).toBe(true)
        if (parts[partIndex].role.startsWith('seat-cushion-')) expect(a.max.y / scale).toBeCloseTo(unscaled.seatHeight, 10)
        if (parts[partIndex].kind === 'back') {
          expect(a.min.y / scale).toBeCloseTo(unscaled.seatHeight, 10)
          expect(a.max.y / scale).toBeCloseTo(unscaled.totalHeight, 10)
        }
        for (const b of bounds.slice(partIndex + 1)) {
          const overlap = Math.min(...axes.map((axis) => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis])))
          expect(overlap / scale).toBeLessThanOrEqual(1e-12)
        }
      }
      const distorted = { ...params, totalHeight: params.seatHeight * 2 ** (60 + Math.floor(15 * sample())) }
      expect(() => generateCornerBenchParts(distorted)).toThrow(/поза допустимим діапазоном/i)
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
  it.each([
    { section: 'corner', thickness: 84, joint: 436, support: 'rear-right' },
    { section: 'right', thickness: 76, joint: 444, support: 'intermediate-right' },
    { section: 'left', thickness: 92, joint: 428, support: 'intermediate-left' },
  ])('keeps the $section seat level and flush with its base at a physical thickness of $thickness mm', ({ section, thickness, joint, support }) => {
    const unit = createBench()
    const cushionRole = `seat-cushion-${section}`
    unit.parts.find(({ role }) => role === cushionRole)!.dimensions.height = thickness
    const project = { version: 2 as const, name: 'Лавка', units: [unit], looseParts: [] }

    const resized = resizeUnit(project, unit.id, { seatHeight: 520 })
    const { parts } = resized.units[0]
    const cushion = parts.find(({ role }) => role === cushionRole)!
    const base = parts.find(({ role }) => role === `seat-base-${section}`)!
    const supportPart = parts.find(({ role }) => role === support)!
    const relations = (part: PartV2) => analyzePlacement(resized, { type: 'part', unitId: unit.id, partId: part.id })

    expect(cushion.dimensions.height).toBe(thickness)
    expect(cushion.material.thickness).toBe(80)
    expect(getFinishedPartBounds(cushion)).toMatchObject({ min: { y: joint }, max: { y: 520 } })
    expect(getFinishedPartBounds(base)).toMatchObject({ min: { y: joint - 18 }, max: { y: joint } })
    expect(getFinishedPartBounds(supportPart)).toMatchObject({ min: { y: 220 }, max: { y: joint - 18 } })
    expect(relations(cushion).find(({ target }) => target.selection.partId === base.id)?.relation)
      .toMatchObject({ kind: 'contact', contact: { kind: 'face', axis: 'y' } })
    expect(relations(base).find(({ target }) => target.selection.partId === supportPart.id)?.relation)
      .toMatchObject({ kind: 'contact', contact: { kind: 'face', axis: 'y' } })
    expect(parts.flatMap(relations).filter(({ relation }) => relation.kind === 'interference')).toEqual([])
  })

  it('joins physically edited back cushions to their backing panels and to each other', () => {
    const unit = createBench()
    const cases = [
      { section: 'corner-right', axis: 'z', dimension: 'depth', thickness: 96 },
      { section: 'corner-left', axis: 'x', dimension: 'width', thickness: 92 },
      { section: 'right', axis: 'z', dimension: 'depth', thickness: 72 },
      { section: 'left', axis: 'x', dimension: 'width', thickness: 76 },
    ] as const
    for (const { section, dimension, thickness } of cases) {
      unit.parts.find(({ role }) => role === `back-cushion-${section}`)!.dimensions[dimension] = thickness
    }
    const project = { version: 2 as const, name: 'Лавка', units: [unit], looseParts: [] }

    const resized = resizeUnit(project, unit.id, { seatHeight: 520, totalHeight: 980 })
    const { parts } = resized.units[0]
    const relations = (part: PartV2) => analyzePlacement(resized, { type: 'part', unitId: unit.id, partId: part.id })
    for (const { section, axis, dimension, thickness } of cases) {
      const cushion = parts.find(({ role }) => role === `back-cushion-${section}`)!
      const backing = parts.find(({ role }) => role === `back-panel-${section}`)!
      expect(cushion.dimensions[dimension]).toBe(thickness)
      expect(getFinishedPartBounds(cushion)).toMatchObject({ min: { y: 520 }, max: { y: 980 } })
      expect(relations(cushion).find(({ target }) => target.selection.partId === backing.id)?.relation)
        .toMatchObject({ kind: 'contact', contact: { kind: 'face', axis } })
    }
    const right = parts.find(({ role }) => role === 'back-cushion-corner-right')!
    const left = parts.find(({ role }) => role === 'back-cushion-corner-left')!
    expect(relations(right).find(({ target }) => target.selection.partId === left.id)?.relation)
      .toMatchObject({ kind: 'contact', contact: { kind: 'face', axis: 'z' } })
    expect(parts.flatMap(relations).filter(({ relation }) => relation.kind === 'interference')).toEqual([])
  })

  it('keeps both intermediate supports at their exact horizontal positions on a height-only edit', () => {
    const unit = createBench()
    unit.parts.find(({ role }) => role === 'intermediate-right')!.localPosition = { x: 25, y: 311, z: -390 }
    unit.parts.find(({ role }) => role === 'intermediate-left')!.localPosition = { x: -460, y: 311, z: 437 }

    const { parts } = resizeCornerBench(unit, { ...unit.params, seatHeight: 520 })

    expect(parts.find(({ role }) => role === 'intermediate-right')?.localPosition).toEqual({ x: 25, y: 321, z: -390 })
    expect(parts.find(({ role }) => role === 'intermediate-left')?.localPosition).toEqual({ x: -460, y: 321, z: 437 })
  })

  it('maps each intermediate support to the same fraction of its new clear wing opening', () => {
    const unit = createBench()
    // The right support is 25% into its available run and the left is 75% into its.
    unit.parts.find(({ role }) => role === 'intermediate-right')!.localPosition.x = 25
    unit.parts.find(({ role }) => role === 'intermediate-left')!.localPosition.z = 437

    const { parts } = resizeCornerBench(unit, { ...unit.params, rightLength: 1500, leftLength: 1450 })

    expect(parts.find(({ role }) => role === 'intermediate-right')?.localPosition).toEqual({ x: 0, y: 311, z: -475 })
    expect(parts.find(({ role }) => role === 'intermediate-left')?.localPosition).toEqual({ x: -500, y: 311, z: 469.5 })
  })

  it('retains seat and back physical thickness on unrelated property edits', () => {
    const unit = createBench()
    unit.parts.find(({ role }) => role === 'seat-cushion-right')!.dimensions.height = 76
    unit.parts.find(({ role }) => role === 'back-cushion-right')!.dimensions.depth = 72

    const { parts } = resizeCornerBench(unit, { ...unit.params, seatHeight: 520, totalHeight: 1000 })

    const cushion = parts.find(({ role }) => role === 'seat-cushion-right')!
    const back = parts.find(({ role }) => role === 'back-cushion-right')!
    expect(cushion.dimensions).toEqual({ width: 900, height: 76, depth: 500 })
    expect(back.dimensions).toEqual({ width: 900, height: 480, depth: 72 })
  })

  it('applies an explicit template thickness change to the corresponding upholstered parts', () => {
    const unit = createBench()
    unit.parts.find(({ role }) => role === 'seat-cushion-right')!.dimensions.height = 76
    unit.parts.find(({ role }) => role === 'back-cushion-right')!.dimensions.depth = 72

    const { parts } = resizeCornerBench(unit, { ...unit.params, cushionThickness: 85 })

    expect(parts.find(({ role }) => role === 'seat-cushion-right')?.dimensions.height).toBe(85)
    expect(parts.find(({ role }) => role === 'back-cushion-right')?.dimensions.depth).toBe(72)
  })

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
    const params = Object.fromEntries(Object.entries(unit.params).map(([key, value]) => [key, value * 2 ** 1013]))
    expect(() => validateCornerBenchParams(params)).not.toThrow()
    expect(() => resizeCornerBench(unit, params)).toThrow(/поза допустимим діапазоном/i)
  })

  it.each([2 ** 54, 1e20])('rejects positioned parts that lose their span when translated to X=%s', (x) => {
    const unit = createBench()
    unit.position.x = x
    expect(() => resizeCornerBench(unit, { ...unit.params, rightLength: 1500 })).toThrow(/поза допустимим діапазоном/i)
  })

  it('keeps personalized material thickness through wing and nominal thickness changes', () => {
    const unit = createBench()
    const cushion = unit.parts.find(({ role }) => role === 'seat-cushion-right')!
    const personalized = { ...cushion.material, thickness: 92 }
    cushion.material = personalized

    const wing = resizeCornerBench(unit, { ...unit.params, rightLength: 1500 })
    expect(wing.parts.find(({ role }) => role === 'seat-cushion-right')).toMatchObject({
      material: personalized, dimensions: { width: 1000, height: 80 },
    })

    const thicker = resizeCornerBench(unit, { ...unit.params, cushionThickness: 90, backThickness: 85, panelThickness: 20 })
    expect(thicker.parts.find(({ role }) => role === 'seat-cushion-right')).toMatchObject({
      material: personalized, dimensions: { height: 90 },
    })
    expect(thicker.parts.find(({ role }) => role === 'seat-cushion-left')).toMatchObject({
      material: { thickness: 90 }, dimensions: { height: 90 },
    })
    expect(thicker.parts.find(({ role }) => role === 'back-cushion-left')).toMatchObject({
      material: { thickness: 85 }, dimensions: { width: 85 },
    })
    expect(thicker.parts.find(({ role }) => role === 'seat-base-left')).toMatchObject({
      material: { thickness: 20 }, dimensions: { height: 20 },
    })

    const matching = resizeCornerBench(unit, { ...unit.params, cushionThickness: 92 })
    const thinner = resizeCornerBench({ ...unit, ...matching }, { ...matching.params, cushionThickness: 90 })
    expect(thinner.parts.find(({ role }) => role === 'seat-cushion-right')).toMatchObject({
      material: personalized, dimensions: { height: 90 },
    })
  })

  it('rejects a shrink that leaves no raw width underneath retained banding', () => {
    const unit = createBench()
    unit.parts.find(({ role }) => role === 'seat-cushion-right')!.edgeBanding = {
      sides: ['minU'], thickness: 40, includedInFinishedSize: true,
    }
    const before = structuredClone(unit)
    const project = { version: 2 as const, name: 'Лавка', units: [unit], looseParts: [] }
    const shrink = { rightLength: 537 }
    expect(() => resizeCornerBench(unit, { ...unit.params, ...shrink })).toThrow(/зменште товщину кромки/i)
    expect(() => resizeUnit(project, unit.id, shrink)).toThrow(/зменште товщину кромки/i)
    expect(unit).toEqual(before)
  })
})
