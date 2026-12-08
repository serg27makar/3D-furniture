import { describe, expect, it } from 'vitest'
import { addUnit } from '../units'
import type { CabinetFacadeKind, FurnitureProjectV2, FurnitureUnit } from '../types'
import { generateCabinetFacadeParts, getCabinetOpenings } from './cabinetFacades'

const empty: FurnitureProjectV2 = { version: 2, name: 'Test', units: [], looseParts: [] }

function cabinet(shelfCount = 1): FurnitureUnit {
  return addUnit(empty, 'cabinet', { shelfCount }).units[0]
}

describe('cabinet facade geometry', () => {
  it('finds real openings between the plinth, top and shelves', () => {
    const unit = cabinet(1)
    const openings = getCabinetOpenings(unit)

    expect(openings).toHaveLength(2)
    expect(openings[0].minY).toBeGreaterThan(unit.parts.find(({ role }) => role === 'plinth')!.localPosition.y)
    expect(openings[0].maxY).toBeLessThan(openings[1].minY)
    expect(openings[1].maxY).toBeLessThan(unit.parts.find(({ role }) => role === 'top')!.localPosition.y)
  })

  it('returns one usable opening when the cabinet has no shelves', () => {
    const openings = getCabinetOpenings(cabinet(0))
    expect(openings).toHaveLength(1)
    expect(openings[0].maxY).toBeGreaterThan(openings[0].minY)
  })

  it.each<CabinetFacadeKind>(['hinged-single', 'hinged-double', 'sliding', 'horizontal-lift'])(
    'generates separate, coplanar front panels for %s', (kind) => {
      const unit = cabinet(0)
      const [opening] = getCabinetOpenings(unit)
      const parts = generateCabinetFacadeParts(unit, { id: 'front-a', kind, opening, count: kind === 'hinged-single' || kind === 'horizontal-lift' ? 1 : 2 })

      expect(parts.length).toBe(kind === 'hinged-single' || kind === 'horizontal-lift' ? 1 : 2)
      expect(parts.every(({ thicknessAxis }) => thicknessAxis === 'z')).toBe(true)
      expect(parts.every(({ localPosition, dimensions }) => localPosition.z + dimensions.depth / 2 === unit.params.depth / 2 + unit.params.panelThickness)).toBe(true)
      expect(new Set(parts.map(({ role }) => role)).size).toBe(parts.length)
    },
  )

  it('generates drawer boxes as individual parts behind each front', () => {
    const unit = cabinet(0)
    const [opening] = getCabinetOpenings(unit)
    const parts = generateCabinetFacadeParts(unit, { id: 'drawers-a', kind: 'drawer-stack', opening, count: 2 })
    const fronts = parts.filter(({ role }) => role.includes('front'))
    const boxParts = parts.filter(({ role }) => !role.includes('front'))

    expect(fronts).toHaveLength(2)
    expect(boxParts.length).toBeGreaterThanOrEqual(8)
    expect(parts.every(({ role }) => role.startsWith('facade-drawers-a-'))).toBe(true)
    expect(new Set(parts.map(({ role }) => role)).size).toBe(parts.length)
  })

  it('rejects invalid counts and an opening that is no longer present', () => {
    const unit = cabinet(0)
    const [opening] = getCabinetOpenings(unit)

    expect(() => generateCabinetFacadeParts(unit, { id: 'bad-count', kind: 'drawer-stack', opening, count: 0 })).toThrow()
    expect(() => generateCabinetFacadeParts(unit, {
      id: 'stale-opening', kind: 'hinged-single', opening: { id: opening.id, minY: opening.minY, maxY: opening.maxY + 100 }, count: 1,
    })).toThrow()
  })

  it('rejects a drawer stack that cannot fit its box into a very small opening', () => {
    const unit = addUnit(empty, 'cabinet', { height: 120, shelfCount: 0 }).units[0]
    const [opening] = getCabinetOpenings(unit)
    expect(() => generateCabinetFacadeParts(unit, { id: 'tiny-stack', kind: 'drawer-stack', opening, count: 8 })).toThrow(/вміщується/)
  })
})
