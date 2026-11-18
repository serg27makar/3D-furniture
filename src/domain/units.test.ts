import { describe, expect, it } from 'vitest'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import { migrateProject } from './migrateProject'
import { createCabinetTemplate } from './templates/cabinet'
import { getTemplate } from './templates/registry'
import type { FurnitureProjectV2, FurnitureUnit, PartV2 } from './types'
import { addUnit, duplicateUnit, moveUnit, removeUnit, resizeUnit } from './units'

const empty: FurnitureProjectV2 = { version: 2, name: 'Майстерня', units: [], looseParts: [] }

function partWithRole(unit: FurnitureUnit, role: string): PartV2 {
  return unit.parts.find((part) => part.role === role)!
}

describe('unit commands', () => {
  it('adds independent corner benches at the nearest free positions and preserves them in a V2 round-trip', () => {
    const project = addUnit(addUnit(empty, 'corner-bench'), 'corner-bench')
    const [first, second] = project.units
    const ids = project.units.flatMap((unit) => [unit.id, ...unit.parts.map(({ id }) => id)])
    expect(new Set(ids).size).toBe(ids.length)
    expect([first.name, second.name]).toEqual(['Кутова лавка', 'Кутова лавка 2'])
    expect(first.templateVersion).toBe(1)
    expect(first.position).toEqual({ x: 0, y: 0, z: 0 })
    expect(second.position).toEqual({ x: 0, y: 0, z: 1420 })
    expect(first.params).not.toBe(second.params)
    expect(first.params).toEqual(second.params)

    const firstCushion = partWithRole(first, 'seat-cushion-corner')
    const secondCushion = partWithRole(second, 'seat-cushion-corner')
    firstCushion.localPosition.y = 465
    firstCushion.dimensions.width = 495
    firstCushion.material.color = '#332211'
    firstCushion.edgeBanding.sides.push('minU')
    expect(secondCushion).toMatchObject({
      localPosition: { y: 460 }, dimensions: { width: 500 },
      material: { color: '#c9b9aa' }, edgeBanding: { sides: [] },
    })
    expect(parseProjectV2(serializeProject(project))).toEqual({ ok: true, project })
  })

  it('resizes a built-in corner-bench instance while keeping the frozen definition at its original dimensions', () => {
    const template = getTemplate('corner-bench', 1)!
    expect(Object.isFrozen(template)).toBe(true)
    expect(Object.isFrozen(template.defaultParams)).toBe(true)
    const project = addUnit(empty, 'corner-bench')
    const [unit] = project.units

    const [resized] = resizeUnit(project, unit.id, { rightLength: 1500 }).units
    expect(partWithRole(resized, 'seat-cushion-right').dimensions.width).toBe(1000)
    expect(partWithRole(unit, 'seat-cushion-right').dimensions.width).toBe(900)
    expect(template.defaultParams.rightLength).toBe(1400)
    expect(addUnit(empty, 'corner-bench').units[0].params.rightLength).toBe(1400)
  })

  it('adds two independent cabinets with stable roles and document-wide unique IDs', () => {
    const firstProject = addUnit(empty, 'cabinet')
    // A V2 file can already contain IDs that resemble generated IDs.
    const loosePart = { ...firstProject.units[0].parts[0], id: 'cabinet-2', localPosition: { x: 2000, y: 0, z: 0 } }
    const project = addUnit({ ...firstProject, looseParts: [loosePart] }, 'cabinet')
    const [first, second] = project.units
    const ids = project.units.flatMap((unit) => [unit.id, ...unit.parts.map((part) => part.id)]).concat(loosePart.id)

    expect(empty.units).toHaveLength(0)
    expect(project.name).toBe('Майстерня')
    expect([first.name, second.name]).toEqual(['Тумбочка', 'Тумбочка 2'])
    expect(new Set(ids).size).toBe(ids.length)
    expect(migrateProject(project)).toBe(project)
    expect(partWithRole(first, 'left')).toMatchObject({ localPosition: { x: -391, y: 450, z: 0 }, thicknessAxis: 'x' })
    expect(partWithRole(second, 'top').thicknessAxis).toBe('y')
    expect(partWithRole(second, 'back').thicknessAxis).toBe('z')
    partWithRole(first, 'top').material.color = '#333333'
    expect(partWithRole(second, 'top').material.color).toBe('#b9824f')
    expect(first.params).not.toBe(second.params)
  })

  it('keeps built-in template metadata and defaults immutable', () => {
    const cabinet = getTemplate('cabinet')!
    expect(Object.isFrozen(cabinet)).toBe(true)
    expect(Object.isFrozen(cabinet.defaultParams)).toBe(true)
    const generated = cabinet.generate(cabinet.defaultParams)
    generated[0].dimensions.width = 10
    generated[0].material.color = '#333333'
    expect(cabinet.generate(cabinet.defaultParams)[0]).toMatchObject({
      dimensions: { width: 18 },
      material: { color: '#b9824f' },
    })
    expect(() => addUnit(empty, 'missing')).toThrow()
    expect(() => addUnit(empty, 'cabinet', { width: 30 })).toThrow()
  })

  it('creates a reopenable project from a large finite cabinet height', () => {
    const project = addUnit(empty, 'cabinet', { height: 1e308, shelfCount: 2 })
    expect(parseProjectV2(serializeProject(project))).toEqual({ ok: true, project })
  })

  it('places the lowest stock shelf above the plinth at the minimum fitting height', () => {
    const [unit] = addUnit(empty, 'cabinet', { height: 72 }).units
    const shelf = partWithRole(unit, 'shelf-1')
    const plinth = partWithRole(unit, 'plinth')
    const top = partWithRole(unit, 'top')
    expect(shelf.localPosition.y - shelf.dimensions.height / 2).toBe(plinth.localPosition.y + plinth.dimensions.height / 2)
    expect(shelf.localPosition.y + shelf.dimensions.height / 2).toBe(top.localPosition.y - top.dimensions.height / 2)
    expect(() => addUnit(empty, 'cabinet', { height: 71.9 })).toThrow(/полиц|полиць/i)
  })

  it('rejects a high shelf count even when the cabinet has room for it', () => {
    expect(() => addUnit(empty, 'cabinet', { height: 10000, shelfCount: 101 })).toThrow(/100/)
  })

  it('resizes stock shelves to fit at the boundary and restores proportional gaps on expansion', () => {
    const project = addUnit(empty, 'cabinet', { shelfCount: 2 })
    const [cabinet] = project.units
    expect(() => resizeUnit(project, cabinet.id, { height: 89.9 })).toThrow(/полиц|полиць/i)

    const squeezed = resizeUnit(project, cabinet.id, { height: 90 })
    expect(squeezed.units[0].parts.filter((part) => part.kind === 'shelf').map((part) => part.localPosition.y)).toEqual([45, 63])
    const expanded = resizeUnit(squeezed, cabinet.id, { height: 120 })
    expect(expanded.units[0].parts.filter((part) => part.kind === 'shelf').map((part) => part.localPosition.y)).toEqual([55, 83])
  })

  it('retains stock clearance checks after changing to an exact fractional panel thickness', () => {
    const project = addUnit(empty, 'cabinet')
    const [cabinet] = project.units
    const thinner = resizeUnit(project, cabinet.id, { panelThickness: 0.1 })
    expect(() => resizeUnit(thinner, cabinet.id, { height: 0.39 })).toThrow(/полиц|полиць/i)
  })

  it('rejects a newly supplied unsafe shelf count during resize', () => {
    const project = addUnit(empty, 'cabinet')
    expect(() => resizeUnit(project, project.units[0].id, { shelfCount: 1e100 })).toThrow(/полиц|полиць/i)
  })

  it('opens a legacy intersection as saved and permits edits that leave the intersection in place', () => {
    const legacy = createCabinetTemplate({ width: 800, height: 60, depth: 420, panelThickness: 18, shelfCount: 1 })
    const project = migrateProject(legacy)
    const [cabinet] = project.units
    const savedShelf = legacy.parts.find((part) => part.kind === 'shelf')!
    expect(savedShelf.position.y).toBe(30)
    expect(partWithRole(cabinet, 'shelf-1').localPosition).toEqual(savedShelf.position)
    const resized = resizeUnit(project, cabinet.id, { width: 810 })
    expect(partWithRole(resized.units[0], 'shelf-1')).toMatchObject({
      localPosition: { y: 30 },
      dimensions: { width: 774 },
    })
  })

  it('uses the nearest deterministic position with 100 mm clearance around units and loose parts', () => {
    const project = addUnit(empty, 'cabinet')
    const loosePart = {
      ...partWithRole(project.units[0], 'top'),
      id: 'obstruction',
      localPosition: { x: 0, y: 18, z: 520 },
      dimensions: { width: 800, height: 36, depth: 420 },
    }
    const scene = { ...project, looseParts: [loosePart] }
    expect(addUnit(project, 'cabinet').units[1].position).toEqual({ x: 0, y: 0, z: 520 })
    expect(addUnit(scene, 'cabinet').units[1].position).toEqual({ x: 0, y: 0, z: -520 })
    expect(addUnit(scene, 'cabinet').units[1].position).toEqual(addUnit(scene, 'cabinet').units[1].position)
  })

  it('places new and duplicated units on the nearest 10 mm grid point with enough clearance', () => {
    const scene = addUnit(empty, 'cabinet', { depth: 421.5 })
    expect(addUnit(scene, 'cabinet').units[1].position).toEqual({ x: 0, y: 0, z: 530 })
    const [source] = scene.units
    const moved = moveUnit(scene, source.id, { x: 23.25, y: 13, z: 0 })
    expect(duplicateUnit(moved, source.id).units[1].position).toEqual({ x: 20, y: 13, z: 530 })
  })

  it('duplicates edited geometry, materials and edge banding with fresh identifiers and nested copies', () => {
    const project = addUnit(empty, 'cabinet')
    const source = project.units[0]
    const shelf = partWithRole(source, 'shelf-1')
    shelf.localPosition.y = 300
    shelf.material.color = '#222222'
    shelf.edgeBanding.sides.push('minU')
    source.parts = source.parts.filter((part) => part.role !== 'plinth')
    const moved = moveUnit(project, source.id, { x: 1000, y: 50, z: 0 })
    const duplicated = duplicateUnit(moved, source.id)
    const duplicate = duplicated.units[1]
    const duplicateShelf = partWithRole(duplicate, 'shelf-1')

    expect(duplicate.id).not.toBe(source.id)
    expect(duplicate.position).toEqual({ x: 1000, y: 50, z: 520 })
    expect(duplicate.params).toEqual(source.params)
    expect(duplicate.params).not.toBe(source.params)
    expect(duplicate.parts).toHaveLength(source.parts.length)
    expect(duplicateShelf).toEqual({ ...shelf, id: duplicateShelf.id })
    const ids = duplicated.units.flatMap((unit) => [unit.id, ...unit.parts.map((part) => part.id)])
    expect(new Set(ids).size).toBe(ids.length)
    duplicateShelf.localPosition.y = 500
    duplicateShelf.dimensions.width = 400
    duplicateShelf.material.color = '#ffffff'
    duplicateShelf.edgeBanding.sides.push('maxV')
    expect(shelf).toMatchObject({
      localPosition: { y: 300 },
      dimensions: { width: 764 },
      material: { color: '#222222' },
      edgeBanding: { sides: ['minU'] },
    })
    expect(source.position).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('resizes the cabinet while preserving edits and proportional shelf placement by role', () => {
    const project = addUnit(empty, 'cabinet', { shelfCount: 2 })
    const unit = project.units[0]
    const shelf = partWithRole(unit, 'shelf-2')
    shelf.localPosition.y = 234 // One quarter of the original clear opening, measured from the bottom panel.
    shelf.localPosition.x = 15
    shelf.dimensions.width = 750
    shelf.material.color = '#222222'
    shelf.edgeBanding = { sides: ['minU'], thickness: 2, includedInFinishedSize: true }
    const extra = { ...structuredClone(shelf), id: 'custom-board', role: 'custom-board', kind: 'board' as const }
    unit.parts = unit.parts.filter((part) => part.role !== 'back' && part.role !== 'shelf-1').concat(extra)

    const resized = resizeUnit(project, unit.id, { width: 1000, height: 1000 })
    const regenerated = resized.units[0]
    expect(regenerated.params).toMatchObject({ width: 1000, height: 1000, shelfCount: 1 })
    expect(partWithRole(regenerated, 'top').dimensions.width).toBe(1000)
    expect(regenerated.parts.some((part) => part.role === 'back' || part.role === 'shelf-1')).toBe(false)
    expect(partWithRole(regenerated, 'custom-board')).toEqual(extra)
    expect(partWithRole(regenerated, 'shelf-2')).toMatchObject({
      id: shelf.id,
      localPosition: { x: 15, y: 259 },
      dimensions: { width: 950 },
      material: { color: '#222222' },
      edgeBanding: { sides: ['minU'], thickness: 2, includedInFinishedSize: true },
    })
    expect(shelf.localPosition.y).toBe(234)
    expect(() => resizeUnit(project, unit.id, { depth: 18 })).toThrow()
  })

  it('moves and removes only the specified unit', () => {
    const project = addUnit(addUnit(empty, 'cabinet'), 'cabinet')
    const [first, second] = project.units
    const position = { x: 125.25, y: 0, z: -40 }
    const moved = moveUnit(project, second.id, position)
    expect(moved.units[0]).toBe(first)
    expect(moved.units[1]).toMatchObject({ position, parts: second.parts })
    expect(moved.units[1].position).not.toBe(position)
    expect(second.position).toEqual({ x: 0, y: 0, z: 520 })
    expect(() => moveUnit(project, second.id, { ...position, x: Infinity })).toThrow()
    expect(removeUnit(moved, second.id).units).toEqual([first])
    expect(removeUnit(moved, 'unknown')).toBe(moved)
  })

  it('keeps custom shelf dimensions and scales the shelf position with the cabinet opening', () => {
    const project = addUnit(empty, 'cabinet')
    const [unit] = project.units
    const shelf = {
      ...structuredClone(partWithRole(unit, 'shelf-1')),
      id: 'custom-shelf',
      role: 'extra-storage',
      localPosition: { x: 25, y: 666, z: -10 },
      dimensions: { width: 500, height: 25, depth: 300 },
    }
    unit.parts.push(shelf)

    const [resized] = resizeUnit(project, unit.id, { height: 1000, width: 1000 }).units
    expect(resized.params.shelfCount).toBe(2)
    expect(partWithRole(resized, 'extra-storage')).toEqual({
      ...shelf,
      localPosition: { x: 25, y: 741, z: -10 },
    })
  })
})
