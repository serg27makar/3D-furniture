import { describe, expect, it } from 'vitest'
import { getFinishedPartBounds } from './edgeBanding'
import { movePart, moveUnit, resizePartFace, resizeUnitFace } from './transforms'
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
    expect(result.units[0].params).toMatchObject({ width: 850, panelThickness: 22 })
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
