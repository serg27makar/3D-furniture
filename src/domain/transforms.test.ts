import { describe, expect, it } from 'vitest'
import { analyzePlacement } from '../geometry/relations'
import { getFinishedPartBounds, getFinishedUnitBounds } from './edgeBanding'
import { movePart, moveUnit, resizePartFace, resizeUnit, resizeUnitFace } from './transforms'
import type { FurnitureProjectV2, PartV2 } from './types'
import { addUnit } from './units'

function cabinetFixture() {
  const base: FurnitureProjectV2 = { version: 2, name: 'Fixture', units: [], looseParts: [] }
  const project = addUnit(addUnit(base, 'cabinet'), 'cabinet')
  const [cabinet] = project.units
  const shelf = cabinet.parts.find((part) => part.role === 'shelf-1')!
  const selection = { type: 'part', unitId: cabinet.id, partId: shelf.id } as const
  return { project, cabinet, shelf, selection }
}

describe('domain transforms', () => {
  it('moves only the targeted unit in millimeters and leaves all local parts intact', () => {
    const { project, cabinet } = cabinetFixture()
    const position = { x: 150.25, y: 20, z: -35.5 }
    const moved = moveUnit(project, cabinet.id, position)
    position.x = 0

    expect(moved.units[0].position).toEqual({ x: 150.25, y: 20, z: -35.5 })
    expect(moved.units[0].parts).toBe(cabinet.parts)
    expect(moved.units[1]).toBe(project.units[1])
    expect(cabinet.position).toEqual({ x: 0, y: 0, z: 0 })
    expect(moveUnit(moved, cabinet.id, { ...moved.units[0].position })).toBe(moved)
  })

  it('moves a child to an absolute local position inside a translated unit', () => {
    const { project, cabinet, shelf, selection } = cabinetFixture()
    const placed = moveUnit(project, cabinet.id, { x: 1000, y: 30, z: -500 })
    const target = { x: 12.5, y: 243, z: -9.25 }
    const moved = movePart(placed, selection, target)
    target.y = 0

    const nextUnit = moved.units[0]
    const nextShelf = nextUnit.parts.find((part) => part.id === shelf.id)!
    expect(nextUnit.position).toBe(placed.units[0].position)
    expect(nextUnit.parts[0]).toBe(cabinet.parts[0])
    expect(nextShelf.localPosition).toEqual({ x: 12.5, y: 243, z: -9.25 })
    expect(shelf.localPosition).toEqual({ x: 0, y: 459, z: 9 })
    expect(nextShelf.dimensions).toBe(shelf.dimensions)
    expect(moved.units[1]).toBe(project.units[1])
    expect(movePart(moved, selection, nextShelf.localPosition)).toBe(moved)
  })

  it('moves a loose part in world space without matching an incorrect unit owner', () => {
    const { project, shelf } = cabinetFixture()
    const loose: PartV2 = { ...shelf, id: 'loose' }
    const withLoosePart = { ...project, looseParts: [loose] }
    const position = { x: -10.5, y: 123, z: 30 }
    const moved = movePart(withLoosePart, { type: 'part', partId: loose.id }, position)

    expect(moved.units).toBe(project.units)
    expect(moved.looseParts[0].localPosition).toEqual(position)
    expect(loose.localPosition).toBe(shelf.localPosition)
    expect(movePart(withLoosePart, { type: 'part', partId: loose.id, unitId: project.units[0].id }, position))
      .toBe(withLoosePart)
  })

  it.each([
    { side: 'max', delta: 25, width: 789, center: 12.5, min: -382, max: 407 },
    { side: 'max', delta: -25, width: 739, center: -12.5, min: -382, max: 357 },
    { side: 'min', delta: 25, width: 739, center: 12.5, min: -357, max: 382 },
    { side: 'min', delta: -25, width: 789, center: -12.5, min: -407, max: 382 },
  ] as const)('moves the $side face by $delta mm while anchoring the opposite face', ({ side, delta, width, center, min, max }) => {
    const { project, cabinet, shelf, selection } = cabinetFixture()
    const resized = resizePartFace(project, selection, { axis: 'x', side }, delta)
    const next = resized.units[0].parts.find((part) => part.id === shelf.id)!
    const bounds = getFinishedPartBounds(next)

    expect(next.dimensions).toEqual({ width, height: 18, depth: 402 })
    expect(next.localPosition).toEqual({ x: center, y: 459, z: 9 })
    expect([bounds.min.x, bounds.max.x]).toEqual([min, max])
    expect(next.material).toBe(shelf.material)
    expect(next.edgeBanding).toBe(shelf.edgeBanding)
    expect(cabinet.parts.find((part) => part.id === shelf.id)).toBe(shelf)
    expect(shelf.dimensions.width).toBe(764)
  })

  it('resizes a loose part face along depth using its world coordinates', () => {
    const { project, shelf } = cabinetFixture()
    const loose = { ...shelf, id: 'loose' }
    const withLoose = { ...project, looseParts: [loose] }
    const resized = resizePartFace(withLoose, { type: 'part', partId: loose.id }, { axis: 'z', side: 'min' }, 30.5)
    expect(resized.looseParts[0]).toMatchObject({
      dimensions: { width: 764, height: 18, depth: 371.5 },
      localPosition: { x: 0, y: 459, z: 24.25 },
    })
    expect(getFinishedPartBounds(resized.looseParts[0]).max.z).toBe(210)
  })

  it.each([['left', 'x'], ['shelf-1', 'y'], ['back', 'z']] as const)(
    'keeps both %s thickness faces disabled on the %s axis',
    (role, axis) => {
      const { project, cabinet } = cabinetFixture()
      const part = cabinet.parts.find((candidate) => candidate.role === role)!
      const selection = { type: 'part', partId: part.id, unitId: cabinet.id } as const

      expect(resizePartFace(project, selection, { axis, side: 'min' }, 12)).toBe(project)
      expect(resizePartFace(project, selection, { axis, side: 'max' }, 12)).toBe(project)
    },
  )

  it.each([
    { axis: 'x', side: 'max', delta: 100, param: 'width', size: 900, position: 50, min: -400, max: 500 },
    { axis: 'x', side: 'min', delta: -100, param: 'width', size: 900, position: -50, min: -500, max: 400 },
    { axis: 'y', side: 'max', delta: 40, param: 'height', size: 940, position: 0, min: 0, max: 940 },
    { axis: 'y', side: 'min', delta: -40, param: 'height', size: 940, position: -40, min: -40, max: 900 },
    { axis: 'z', side: 'max', delta: 50, param: 'depth', size: 470, position: 25, min: -210, max: 260 },
    { axis: 'z', side: 'min', delta: -50, param: 'depth', size: 470, position: -25, min: -260, max: 210 },
  ] as const)('resizes a cabinet on its $axis $side face and anchors the opposite face', ({ axis, side, delta, param, size, position, min, max }) => {
    const { project, cabinet } = cabinetFixture()
    const resized = resizeUnitFace(project, cabinet.id, { axis, side }, delta)
    const unit = resized.units[0]
    const bounds = unit.parts.map(getFinishedPartBounds)
    expect(unit.params).toEqual({ ...cabinet.params, [param]: size })
    expect(unit.position).toEqual({ ...cabinet.position, [axis]: position })
    expect(Math.min(...bounds.map((part) => part.min[axis])) + unit.position[axis]).toBe(min)
    expect(Math.max(...bounds.map((part) => part.max[axis])) + unit.position[axis]).toBe(max)
    expect(resized.units[1]).toBe(project.units[1])
  })

  it.each([
    { axis: 'x', side: 'max', delta: 100, param: 'rightLength', size: 1500, min: -577, max: 923 },
    { axis: 'x', side: 'min', delta: -100, param: 'rightLength', size: 1500, min: -677, max: 823 },
    { axis: 'z', side: 'max', delta: 130, param: 'leftLength', size: 1450, min: -310, max: 1140 },
    { axis: 'z', side: 'min', delta: -130, param: 'leftLength', size: 1450, min: -440, max: 1010 },
    { axis: 'y', side: 'max', delta: 60, param: 'totalHeight', size: 1010, min: -40, max: 970 },
    { axis: 'y', side: 'min', delta: -60, param: 'totalHeight', size: 1010, min: -100, max: 910 },
  ] as const)('resizes the bench on its $axis $side face and anchors the opposite face', ({ axis, side, delta, param, size, min, max }) => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const positioned = moveUnit(project, project.units[0].id, { x: 123, y: -40, z: 350 })
    const [bench] = positioned.units
    const [resized] = resizeUnitFace(positioned, bench.id, { axis, side }, delta).units
    const bounds = getFinishedUnitBounds(resized.parts)!
    expect(resized.params).toEqual({ ...bench.params, [param]: size })
    expect(bounds.min[axis] + resized.position[axis]).toBeCloseTo(min, 9)
    expect(bounds.max[axis] + resized.position[axis]).toBeCloseTo(max, 9)
    const dimensions = { x: 'width', y: 'height', z: 'depth' } as const
    expect(resized.parts.map(({ id }) => id)).toEqual(bench.parts.map(({ id }) => id))
    for (const [index, part] of resized.parts.entries()) {
      const original = bench.parts[index]
      const thickness = dimensions[original.thicknessAxis]
      expect(part.thicknessAxis).toBe(original.thicknessAxis)
      expect(part.dimensions[thickness]).toBe(original.dimensions[thickness])
      expect(part.material.thickness).toBe(original.material.thickness)
    }
  })

  it.each([
    { axis: 'x', side: 'max', delta: 100, param: 'rightLength', size: 1500, min: -700, max: 800 },
    { axis: 'x', side: 'min', delta: -100, param: 'rightLength', size: 1500, min: -800, max: 700 },
    { axis: 'z', side: 'max', delta: 130, param: 'leftLength', size: 1450, min: -660, max: 790 },
    { axis: 'z', side: 'min', delta: -130, param: 'leftLength', size: 1450, min: -790, max: 660 },
    { axis: 'y', side: 'max', delta: 60, param: 'totalHeight', size: 1010, min: 0, max: 1010 },
    { axis: 'y', side: 'min', delta: -60, param: 'totalHeight', size: 1010, min: -60, max: 950 },
  ] as const)('anchors the $axis $side resize and retains an individually edited cushion thickness', ({ axis, side, delta, param, size, min, max }) => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    const cushion = bench.parts.find(({ role }) => role === 'seat-cushion-corner')!
    const edited = { ...cushion, dimensions: { ...cushion.dimensions, height: 76 } }
    const starting = { ...project, units: [{ ...bench, parts: bench.parts.map((part) => part === cushion ? edited : part) }] }

    const [resized] = resizeUnitFace(starting, bench.id, { axis, side }, delta).units
    const bounds = getFinishedUnitBounds(resized.parts)!
    expect(resized.params).toEqual({ ...bench.params, [param]: size })
    expect(bounds.min[axis] + resized.position[axis]).toBeCloseTo(min, 9)
    expect(bounds.max[axis] + resized.position[axis]).toBeCloseTo(max, 9)
    expect(resized.parts.find(({ id }) => id === cushion.id)).toMatchObject({
      dimensions: { height: 76 }, thicknessAxis: 'y', material: { thickness: 80 },
    })
  })

  it.each([
    { axis: 'x', delta: 100, right: { x: 0, z: -390 }, left: { x: -510, z: 437 } },
    { axis: 'z', delta: 130, right: { x: 25, z: -455 }, left: { x: -460, z: 469.5 } },
    { axis: 'y', delta: 60, right: { x: 25, z: -390 }, left: { x: -460, z: 437 } },
  ] as const)('preserves the two intermediate support positions during $axis cage resize', ({ axis, delta, right, left }) => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    bench.parts.find(({ role }) => role === 'intermediate-right')!.localPosition = { x: 25, y: 311, z: -390 }
    bench.parts.find(({ role }) => role === 'intermediate-left')!.localPosition = { x: -460, y: 311, z: 437 }

    const [resized] = resizeUnitFace(project, bench.id, { axis, side: 'max' }, delta).units

    expect(resized.parts.find(({ role }) => role === 'intermediate-right')?.localPosition).toEqual({ ...right, y: 311 })
    expect(resized.parts.find(({ role }) => role === 'intermediate-left')?.localPosition).toEqual({ ...left, y: 311 })
  })

  it.each([
    { axis: 'x', param: 'rightLength', size: 1500, delta: 25, min: -682, max: 59, right: { x: 0 }, left: { x: -500 } },
    { axis: 'z', param: 'leftLength', size: 1450, delta: 97.5, min: -642, max: 543.5, right: { z: -475 }, left: { z: 469.5 } },
  ] as const)('matches numeric sizing with the cage when an intermediate support defines the $axis face', ({ axis, param, size, delta, min, max, right, left }) => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    const rightSupport = bench.parts.find(({ role }) => role === 'intermediate-right')!
    const leftSupport = bench.parts.find(({ role }) => role === 'intermediate-left')!
    rightSupport.localPosition.x = 25
    leftSupport.localPosition.z = 437
    bench.parts = [rightSupport, leftSupport]

    const [numeric] = resizeUnit(project, bench.id, { [param]: size }).units
    const [cage] = resizeUnitFace(project, bench.id, { axis, side: 'max' }, delta).units
    const bounds = getFinishedUnitBounds(cage.parts)!
    expect(cage.params).toEqual(numeric.params)
    expect(cage.parts).toEqual(numeric.parts)
    expect(cage.parts.map(({ id }) => id)).toEqual([rightSupport.id, leftSupport.id])
    expect(cage.parts[0].localPosition).toMatchObject(right)
    expect(cage.parts[1].localPosition).toMatchObject(left)
    expect(bounds.min[axis] + cage.position[axis]).toBeCloseTo(min, 10)
    expect(bounds.max[axis] + cage.position[axis]).toBeCloseTo(max, 10)
  })

  it('fits a cage resize through an envelope face change from a support to a custom part', () => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    const right = bench.parts.find(({ role }) => role === 'intermediate-right')!
    const left = bench.parts.find(({ role }) => role === 'intermediate-left')!
    const custom: PartV2 = { ...structuredClone(right), id: 'custom-part', role: 'custom-board', localPosition: { x: 11, y: 150, z: 0 } }
    right.localPosition.x = 25
    left.localPosition.z = 437
    bench.parts = [right, left, custom]

    const [cage] = resizeUnitFace(project, bench.id, { axis: 'x', side: 'max' }, 86).units
    const bounds = getFinishedUnitBounds(cage.parts)!

    expect(cage.params.rightLength).toBe(1600)
    expect(cage.parts[0].localPosition.x).toBe(-25)
    expect(cage.parts[2]).toEqual(custom)
    expect(bounds.min.x + cage.position.x).toBe(-682)
    expect(bounds.max.x + cage.position.x).toBe(120)
  })

  it.each([
    { start: 5.741813480854034, atContact: 70.89963214086197 },
    { start: 37.26783886551857, atContact: -22.568227104972323 },
  ])('reaches the minimum span when a fractional support crosses a fixed part from X=$start', ({ start, atContact }) => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    const support = bench.parts.find(({ role }) => role === 'intermediate-right')!
    support.localPosition.x = start
    const custom: PartV2 = {
      ...structuredClone(support), id: 'custom-part', role: 'custom-panel',
      localPosition: { ...support.localPosition, x: atContact, y: 900 },
    }
    bench.parts = [support, custom]
    const initial = getFinishedUnitBounds(bench.parts)!
    const delta = 18 - (initial.max.x - initial.min.x)

    const [cage] = resizeUnitFace(project, bench.id, { axis: 'x', side: 'max' }, delta).units
    const bounds = getFinishedUnitBounds(cage.parts)!

    expect(cage.parts[0].localPosition.x).toBeCloseTo(atContact, 10)
    expect(cage.parts[1]).toBe(custom)
    expect(bounds.min.x + cage.position.x).toBeCloseTo(initial.min.x, 10)
    expect(bounds.max.x + cage.position.x).toBeCloseTo(initial.min.x + 18, 10)
  })

  it('shrinks a banded bench to its dragged finished face without opening or intersecting the corner seam', () => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    const right = bench.parts.find(({ role }) => role === 'seat-base-right')!
    const corner = bench.parts.find(({ role }) => role === 'seat-base-corner')!
    const banded: PartV2 = { ...right, edgeBanding: { sides: ['maxU'], thickness: 2, includedInFinishedSize: false } }
    const starting = { ...project, units: [{ ...bench, parts: bench.parts.map((part) => part === right ? banded : part) }] }
    const selection = { type: 'part', unitId: bench.id, partId: right.id } as const
    const seam = (scene: FurnitureProjectV2) => analyzePlacement(scene, selection).find(
      ({ target }) => target.selection.partId === corner.id,
    )?.relation
    expect(seam(starting)).toMatchObject({ kind: 'contact' })
    const resized = resizeUnitFace(starting, bench.id, { axis: 'x', side: 'max' }, -200)
    const [shrunken] = resized.units
    const bounds = getFinishedUnitBounds(shrunken.parts)!
    expect(bounds.min.x + shrunken.position.x).toBeCloseTo(-700, 9)
    expect(bounds.max.x + shrunken.position.x).toBeCloseTo(502, 9)
    expect(shrunken.parts.find(({ id }) => id === right.id)?.edgeBanding).toEqual(banded.edgeBanding)
    expect(seam(resized)).toMatchObject({ kind: 'contact' })
    for (const part of shrunken.parts) {
      expect(analyzePlacement(resized, { ...selection, partId: part.id })
        .filter(({ relation }) => relation.kind === 'interference')).toEqual([])
    }
  })

  it('fits an added part on a finished outer face without disturbing its local geometry or reviving a deleted role', () => {
    const project = addUnit({ version: 2, name: 'Fixture', units: [], looseParts: [] }, 'corner-bench')
    const [bench] = project.units
    const removed = bench.parts.find(({ role }) => role === 'seat-cushion-corner')!
    const added: PartV2 = {
      ...removed, id: 'added', role: 'custom-board', localPosition: { x: 1000, y: 380, z: 30 },
      dimensions: { width: 100, height: 80, depth: 100 },
    }
    const starting = { ...project, units: [{ ...bench, parts: bench.parts.filter((part) => part !== removed).concat(added) }] }

    const [resized] = resizeUnitFace(starting, bench.id, { axis: 'x', side: 'max' }, 80).units
    const bounds = getFinishedUnitBounds(resized.parts)!
    expect(resized.params.rightLength).toBe(1560)
    expect(resized.parts).not.toContainEqual(expect.objectContaining({ role: removed.role }))
    expect(resized.parts.find(({ id }) => id === added.id)).toEqual(added)
    expect(bounds.min.x + resized.position.x).toBeCloseTo(-700, 9)
    expect(bounds.max.x + resized.position.x).toBeCloseTo(1130, 9)
  })

  it.each([
    { axis: 'x', side: 'max', delta: 100, dimension: 'width', role: 'left', moved: 500, custom: -600, min: -611, max: 509 },
    { axis: 'x', side: 'min', delta: 60, dimension: 'width', role: 'left', moved: 500, custom: -600, min: -611, max: 509 },
    { axis: 'y', side: 'max', delta: -40, dimension: 'height', role: 'top', moved: 1000, custom: -120, min: -131, max: 1009 },
    { axis: 'y', side: 'min', delta: -50, dimension: 'height', role: 'top', moved: 1000, custom: -120, min: -131, max: 1009 },
    { axis: 'z', side: 'max', delta: 70, dimension: 'depth', role: 'back', moved: 300, custom: -300, min: -311, max: 309 },
    { axis: 'z', side: 'min', delta: 40, dimension: 'depth', role: 'back', moved: 300, custom: -300, min: -311, max: 309 },
  ] as const)('moves the actual $axis $side face of an edited unit by $delta mm', ({ axis, side, delta, dimension, role, moved, custom, min, max }) => {
    const { project, cabinet } = cabinetFixture()
    const stock = cabinet.parts.find((part) => part.role === role)!
    const edited = { ...stock, localPosition: { ...stock.localPosition, [axis]: moved } }
    const customPart: PartV2 = {
      ...stock, id: 'made-to-fit', role: 'made-to-fit', thicknessAxis: axis,
      localPosition: { ...stock.localPosition, [axis]: custom },
      dimensions: { ...stock.dimensions, [dimension]: 22 },
      material: { ...stock.material, thickness: 22 },
    }
    const position = { x: 123, y: -250, z: 315 }
    const parts = cabinet.parts.map((part) => part === stock ? edited : part).concat(customPart)
    const starting = { ...project, units: [{ ...cabinet, position, parts }, project.units[1]] }

    const resized = resizeUnitFace(starting, cabinet.id, { axis, side }, delta)
    const unit = resized.units[0]
    const bounds = unit.parts.map(getFinishedPartBounds)
    const targetMin = min + position[axis] + (side === 'min' ? delta : 0)
    const targetMax = max + position[axis] + (side === 'max' ? delta : 0)
    expect(Math.min(...bounds.map((part) => part.min[axis])) + unit.position[axis]).toBeCloseTo(targetMin, 9)
    expect(Math.max(...bounds.map((part) => part.max[axis])) + unit.position[axis]).toBeCloseTo(targetMax, 9)
    expect(unit.params[dimension]).toBeCloseTo(cabinet.params[dimension] * ((targetMax - targetMin) / (max - min)), 9)
    expect(unit.parts.map((part) => part.id)).toEqual(parts.map((part) => part.id))
    expect(unit.parts.find((part) => part.id === edited.id)?.dimensions[dimension]).toBe(18)
    expect(unit.parts.find((part) => part.id === customPart.id)).toMatchObject({
      dimensions: customPart.dimensions, material: customPart.material, thicknessAxis: axis,
    })
    expect(resized.units[1]).toBe(project.units[1])
  })

  it('extends a custom broad part that defines both finished faces and keeps its banding thickness', () => {
    const { project, cabinet, shelf } = cabinetFixture()
    const custom: PartV2 = {
      ...shelf, id: 'extra-shelf', role: 'extra-shelf',
      dimensions: { ...shelf.dimensions, width: 1040 },
      edgeBanding: { sides: ['minU'], thickness: 2, includedInFinishedSize: false },
    }
    const starting = { ...project, units: [{ ...cabinet, parts: [...cabinet.parts, custom] }, project.units[1]] }

    const resized = resizeUnitFace(starting, cabinet.id, { axis: 'x', side: 'max' }, 100)
    const unit = resized.units[0]
    const after = unit.parts.find((part) => part.id === custom.id)!
    const bounds = getFinishedPartBounds(after)
    expect(bounds.min.x + unit.position.x).toBeCloseTo(-522, 9)
    expect(bounds.max.x + unit.position.x).toBeCloseTo(620, 9)
    expect(after.dimensions).toMatchObject({ width: 1140, height: 18, depth: 402 })
    expect(after.edgeBanding).toBe(custom.edgeBanding)
  })

  it('lets a broad part move the dragged face while a thickness-spanning part stays anchored', () => {
    const { project, cabinet, shelf } = cabinetFixture()
    const left = cabinet.parts.find((part) => part.role === 'left')!
    const wall = { ...left, localPosition: { ...left.localPosition, x: 0 } }
    const broad: PartV2 = {
      ...shelf, id: 'broad', role: 'broad', kind: 'board',
      dimensions: { ...shelf.dimensions, width: 18 },
    }
    const starting = { ...project, units: [{ ...cabinet, parts: [wall, broad] }, project.units[1]] }

    const resized = resizeUnitFace(starting, cabinet.id, { axis: 'x', side: 'max' }, 20)
    const unit = resized.units[0]
    const [afterWall, afterBroad] = unit.parts.map(getFinishedPartBounds)
    expect(unit.parts[0].dimensions.width).toBe(18)
    expect(unit.parts[1].dimensions.height).toBe(18)
    expect(afterWall.min.x + unit.position.x).toBeCloseTo(-9, 9)
    expect(afterBroad.min.x + unit.position.x).toBeCloseTo(-9, 9)
    expect(afterBroad.max.x + unit.position.x).toBeCloseTo(29, 9)
  })

  it('rejects an envelope change when the sole part spans both faces with its thickness', () => {
    const { project, cabinet } = cabinetFixture()
    const left = cabinet.parts.find((part) => part.role === 'left')!
    const starting = { ...project, units: [{ ...cabinet, parts: [left] }, project.units[1]] }

    expect(() => resizeUnitFace(starting, cabinet.id, { axis: 'x', side: 'max' }, 100)).toThrow(/Товщина/)
    expect(starting.units[0].parts[0].dimensions.width).toBe(18)
  })

  it('preserves imported cabinet and part thickness during an envelope resize', () => {
    const base: FurnitureProjectV2 = { version: 2, name: 'Imported', units: [], looseParts: [] }
    const generated = addUnit(base, 'cabinet', { panelThickness: 22 })
    const [cabinet] = generated.units
    const right = cabinet.parts.find((part) => part.role === 'right')!
    const imported = {
      ...generated,
      units: [{ ...cabinet, parts: cabinet.parts.map((part) => part === right
        ? { ...right, dimensions: { ...right.dimensions, width: 24 }, material: { ...right.material, thickness: 24 } }
        : part) }],
    }

    const result = resizeUnitFace(imported, cabinet.id, { axis: 'x', side: 'max' }, 50)
    expect(result.units[0].params.panelThickness).toBe(22)
    expect(result.units[0].params.width).toBeCloseTo(800 + 50 * (800 / 801), 9)
    expect(result.units[0].parts.find((part) => part.id === right.id))
      .toMatchObject({ dimensions: { width: 24 }, material: { thickness: 24 }, thicknessAxis: 'x' })
  })

  it('rejects an envelope resize if a differently oriented imported part would change thickness', () => {
    const { project, cabinet, shelf } = cabinetFixture()
    const imported = { ...project, units: [{ ...cabinet, parts: cabinet.parts.map((part) =>
      part === shelf ? { ...shelf, thicknessAxis: 'x' as const } : part) }, project.units[1]] }
    expect(() => resizeUnitFace(imported, cabinet.id, { axis: 'x', side: 'max' }, 50)).toThrow(/Товщина/)
    expect(imported.units[0].parts.at(-1)?.dimensions.width).toBe(764)
  })

  it('rejects invalid positions and dimensions while retaining the original geometry', () => {
    const { project, shelf, selection } = cabinetFixture()
    expect(() => movePart(project, selection, { ...shelf.localPosition, y: Infinity })).toThrow()
    expect(() => resizePartFace(project, selection, { axis: 'x', side: 'max' }, NaN)).toThrow()
    expect(() => resizePartFace(project, selection, { axis: 'x', side: 'min' }, 764)).toThrow()
    expect(shelf.dimensions).toEqual({ width: 764, height: 18, depth: 402 })
  })
})
