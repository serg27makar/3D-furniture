import { Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { isProjectV2 } from '../domain/migrateProject'
import { at, board, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import { getResizeCage } from './resizeAdapter'
import { getMoveTarget } from './transformAdapter'
import { getUnitBounds, toScenePosition } from './units'

const part = board('test-board', at(250, 125, -125), 800, 40, 300)

describe('unit scene projection', () => {
  it('projects identical local part positions relative to separate unit origins', () => {
    const parentPositions = [{ x: 1000, y: -250, z: 500 }, { x: -500, y: 1000, z: -1000 }]
    const worldPositions = parentPositions.map((position) => {
      const unit = new Group()
      unit.position.set(...toScenePosition(position))
      const child = new Group()
      child.position.set(...toScenePosition(part.localPosition))
      unit.add(child)
      return child.getWorldPosition(new Vector3()).toArray()
    })

    expect(worldPositions).toEqual([[1.25, -0.125, 0.375], [-0.25, 1.125, -1.125]])
    expect(toScenePosition(part.localPosition)).toEqual([0.25, 0.125, -0.125])
  })

  it('encloses edited parts using their local centers and dimensions', () => {
    const bounds = getUnitBounds([
      { ...part, dimensions: { width: 500, height: 250, depth: 250 } },
      { ...part, localPosition: { x: -125, y: 750, z: 375 }, dimensions: { width: 250, height: 500, depth: 250 } },
    ])

    expect(bounds).toEqual({ center: [0.125, 0.5, 0.125], size: [0.75, 1, 0.75] })
    expect(getUnitBounds([])).toBeUndefined()
  })

  it('extends the unit outline to an outward band on an asymmetric part', () => {
    const panel = board('base', at(0, 20, 0), 800, 40, 300)
    panel.edgeBanding = { sides: ['minU', 'maxV'], thickness: 20, includedInFinishedSize: false }
    expect(getUnitBounds([panel])).toEqual({ center: [-0.01, 0.02, 0.01], size: [0.82, 0.04, 0.32] })
  })

  it('projects finite centers from finished endpoints at 8e307 and 1.1e308 mm', () => {
    const panel = board('banded', at(8e307, 20, 0), 800, 40, 300)
    panel.edgeBanding = { sides: ['maxU'], thickness: 3e307, includedInFinishedSize: false }
    const owner = unit('translated', at(1e307, 0, 0), [panel])
    const document = project([], [owner])
    expect(isProjectV2(document)).toBe(true)
    const selected = pickUnit(owner.id)

    const outline = getUnitBounds(owner.parts)!
    expect(outline.center[0] / 1e305).toBeCloseTo(0.95, 12)
    expect(outline.size[0] / 1e305).toBeCloseTo(0.3, 12)
    expect(getMoveTarget(document, selected)!.origin.x / 1e305).toBeCloseTo(1.05, 12)
    for (const selection of [selected, pickPart(panel.id, owner.id)]) {
      const cage = getResizeCage(document, selection)!
      expect(cage.center[0] / 1e305).toBeCloseTo(1.05, 12)
      expect(cage.size[0] / 1e305).toBeCloseTo(0.3, 12)
      expect(cage.handles.every(({ position }) => position.every(Number.isFinite))).toBe(true)
      expect(cage.handles.find(({ axis, side }) => axis === 'x' && side === 'min')!.position[0] / 1e305).toBeCloseTo(0.9, 12)
      expect(cage.handles.find(({ axis, side }) => axis === 'x' && side === 'max')!.position[0] / 1e305).toBeCloseTo(1.2, 12)
    }
  })

  it('projects a finite scene span between large opposite-signed endpoints', () => {
    const owner = unit('wide', at(0, 0, 0), [
      board('left', at(-1e308, 20, 0), 800, 40, 300),
      board('right', at(1e308, 20, 0), 800, 40, 300),
    ])
    const document = project([], [owner])
    expect(isProjectV2(document)).toBe(true)
    const selected = pickUnit(owner.id)

    expect(getUnitBounds(owner.parts)!.size[0] / 1e305).toBeCloseTo(2, 12)
    expect(getResizeCage(document, selected)!.size[0] / 1e305).toBeCloseTo(2, 12)
    expect(getMoveTarget(document, selected)!.origin.x).toBe(0)
  })

  it('preserves local cage dimensions when a large translation rounds the world faces together', () => {
    const panel = board('stock', at(0, 20, 0), 800, 40, 300)
    const owner = unit('far', at(1e308, 0, 0), [panel])
    const document = project([], [owner])
    expect(isProjectV2(document)).toBe(true)

    const cage = getResizeCage(document, pickUnit(owner.id))!
    expect(cage.center).toEqual([1e305, 0.02, 0])
    expect(cage.size).toEqual([0.8, 0.04, 0.3])
  })
})
