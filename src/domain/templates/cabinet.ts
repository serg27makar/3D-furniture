import { getFinishedPartBounds, hasValidFinishedPartBounds } from '../edgeBanding'
import type { Axis, FurnitureProject, FurnitureProjectV2, FurnitureUnit, PartV2, Position } from '../types'
import { translateBounds, validateDimensions } from '../validation'
import { defaultMaterial } from '../../editor/factories'
import { signedOverlap } from '../../geometry/aabb'
import { generateCabinetFacadeParts, getCabinetOpenings } from './cabinetFacades'

export interface CabinetParams {
  width: number
  height: number
  depth: number
  panelThickness: number
  shelfCount: number
}

export const cabinetName = 'Тумбочка'
const cabinetMaterial = Object.freeze({ ...defaultMaterial })
const maxGeneratedShelves = 100
type CabinetPart = Omit<PartV2, 'id'>

function validateCabinetDimensions(params: Readonly<Record<string, number>>): void {
  const { width, height, depth, panelThickness: t } = params
  if (!validateDimensions({ width, height, depth }).ok || !Number.isFinite(t) || t <= 0) {
    throw new Error('Некоректні параметри тумбочки')
  }
  if (width <= t * 2 || height <= t * 2 || depth <= t) throw new Error('Панелі не залишають внутрішнього простору')
}

function validateShelfCount(shelfCount: number): void {
  if (!Number.isSafeInteger(shelfCount) || shelfCount < 0 || shelfCount > maxGeneratedShelves) {
    throw new Error(`Вкажіть цілу кількість полиць від 0 до ${maxGeneratedShelves}`)
  }
}

function freeShelfHeight(params: Readonly<Record<string, number>>, shelfCount: number): number {
  // Two thicknesses below the shelves (bottom and plinth), one for the top.
  return params.height - (3 + shelfCount) * params.panelThickness
}

function validateShelfOpening(params: Readonly<Record<string, number>>, shelfCount: number): void {
  if (freeShelfHeight(params, shelfCount) < 0) {
    throw new Error('Недостатньо місця над цоколем. Збільште висоту або зменште кількість полиць чи товщину панелей')
  }
}

export function validateCabinetParams(params: Readonly<Record<string, number>>): void {
  validateCabinetDimensions(params)
  validateShelfCount(params.shelfCount)
  validateShelfOpening(params, params.shelfCount)
}

function minimumShelfCenter(thickness: number, index: number): number {
  return (2.5 + index) * thickness
}

function generateParts(params: Readonly<Record<string, number>>, shelfCenter: (index: number) => number): CabinetPart[] {
  const { width, height, depth, panelThickness: t, shelfCount } = params
  const part = (role: string, name: string, kind: PartV2['kind'], thicknessAxis: Axis,
    x: number, y: number, z: number, w: number, h: number, d: number): CabinetPart => ({
    role, name, kind, thicknessAxis,
    localPosition: { x, y, z },
    dimensions: { width: w, height: h, depth: d },
    material: { ...cabinetMaterial, thickness: t },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  })
  const innerWidth = width - t * 2
  const innerHeight = height - t * 2
  const parts: CabinetPart[] = [
    part('left', 'Ліва боковина', 'panel', 'x', -width / 2 + t / 2, height / 2, 0, t, innerHeight, depth),
    part('right', 'Права боковина', 'panel', 'x', width / 2 - t / 2, height / 2, 0, t, innerHeight, depth),
    part('top', 'Верх', 'panel', 'y', 0, height - t / 2, 0, width, t, depth),
    part('bottom', 'Низ', 'panel', 'y', 0, t / 2, 0, width, t, depth),
    part('back', 'Задня стінка', 'back', 'z', 0, height / 2, -depth / 2 + t / 2, innerWidth, innerHeight, t),
    part('plinth', 'Цоколь', 'panel', 'z', 0, t * 1.5, depth / 2 - t / 2, innerWidth, t, t),
  ]
  for (let index = 0; index < shelfCount; index += 1) {
    parts.push(part(`shelf-${index + 1}`, `Полиця ${index + 1}`, 'shelf', 'y', 0, shelfCenter(index), t / 2, innerWidth, t, depth - t))
  }
  return parts
}

export function generateCabinetParts(params: Readonly<Record<string, number>>): CabinetPart[] {
  validateCabinetParams(params)
  const { panelThickness: t, shelfCount } = params
  const freeHeight = freeShelfHeight(params, shelfCount)
  return generateParts(params, (index) => minimumShelfCenter(t, index) + freeHeight * ((index + 1) / (shelfCount + 1)))
}

export function createCabinetShelf(
  project: FurnitureProjectV2, cabinet: FurnitureUnit, number: number,
): CabinetPart {
  const side = (role: string) => cabinet.parts.find((part) =>
    part.role === role && part.kind === 'panel' && part.thicknessAxis === 'x')
  const left = side('left')
  const right = side('right')
  if (!left || !right) throw new Error(`У «${cabinet.name}» для полиці потрібні ліва й права боковини`)

  const leftBounds = getFinishedPartBounds(left)
  const rightBounds = getFinishedPartBounds(right)
  const minX = leftBounds.max.x
  const maxX = rightBounds.min.x
  const minY = Math.max(leftBounds.min.y, rightBounds.min.y)
  const maxY = Math.min(leftBounds.max.y, rightBounds.max.y)
  const maxZ = Math.min(leftBounds.max.z, rightBounds.max.z)
  let minZ = Math.max(leftBounds.min.z, rightBounds.min.z)

  // A structural back sets the rear edge of a shelf when it crosses the opening.
  const back = cabinet.parts.find((part) => part.role === 'back' && part.kind === 'back' && part.thicknessAxis === 'z')
  if (back) {
    const { min, max } = getFinishedPartBounds(back)
    if (min.x < maxX && max.x > minX && min.y < maxY && max.y > minY && min.z < maxZ) {
      minZ = Math.max(minZ, max.z)
    }
  }

  const noSpace = `Недостатньо місця для додавання полиці у «${cabinet.name}»`
  const thickness = left.dimensions.width
  const dimensions = { width: maxX - minX, height: thickness, depth: maxZ - minZ }
  if (!validateDimensions(dimensions).ok) throw new Error(noSpace)
  const shelf: CabinetPart = {
    role: `shelf-${number}`,
    name: `Полиця ${number}`,
    kind: 'shelf',
    localPosition: { x: minX / 2 + maxX / 2, y: 0, z: minZ / 2 + maxZ / 2 },
    dimensions,
    thicknessAxis: 'y',
    material: { ...cabinetMaterial, thickness },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  }
  const y = findCabinetShelfCenter(project, cabinet, shelf, minY, maxY)
  if (y === undefined) throw new Error(noSpace)
  shelf.localPosition.y = y
  if (!hasValidFinishedPartBounds(shelf, cabinet.position)) throw new Error(noSpace)
  return shelf
}

function findCabinetShelfCenter(
  project: FurnitureProjectV2, cabinet: FurnitureUnit, shelf: CabinetPart, minY: number, maxY: number,
): number | undefined {
  const shelfBounds = getFinishedPartBounds(shelf)
  const partBounds = cabinet.parts.map((part) => ({ role: part.role, ...getFinishedPartBounds(part) }))
  const bottom = partBounds.find((bounds) => bounds.role === 'bottom')
  const top = partBounds.find((bounds) => bounds.role === 'top')
  let cursor = Math.max(minY, bottom?.max.y ?? -Infinity)
  const limit = Math.min(maxY, top?.min.y ?? Infinity)
  const { x, y, z } = cabinet.position
  const inCabinetSpace = (parts: PartV2[], position: Position) => parts.map((part) =>
    translateBounds(translateBounds(getFinishedPartBounds(part), position), { x: -x, y: -y, z: -z }))
  const worldObstacles = project.units.filter((unit) => unit.id !== cabinet.id)
    .flatMap((unit) => inCabinetSpace(unit.parts, unit.position))
  const looseObstacles = inCabinetSpace(project.looseParts, { x: 0, y: 0, z: 0 })
  const obstacles = [...partBounds, ...worldObstacles, ...looseObstacles].filter((bounds) =>
    signedOverlap(shelfBounds, bounds, 'x') > 0 && signedOverlap(shelfBounds, bounds, 'z') > 0
    && bounds.max.y > cursor && bounds.min.y < limit,
  ).sort((a, b) => a.min.y - b.min.y)

  let largestGap = 0
  let center: number | undefined
  const considerGap = (end: number) => {
    const gap = end - cursor
    if (gap >= shelf.dimensions.height && gap > largestGap) {
      largestGap = gap
      center = cursor / 2 + end / 2
    }
  }

  for (const obstacle of obstacles) {
    considerGap(obstacle.min.y)
    cursor = Math.max(cursor, obstacle.max.y)
  }
  considerGap(limit)
  return center
}

function generateLegacyParts(params: Readonly<Record<string, number>>): CabinetPart[] {
  validateCabinetDimensions(params)
  const { height, panelThickness: t, shelfCount } = params
  validateShelfCount(shelfCount)
  return generateParts(params, (index) => t + (height - 2 * t) * ((index + 1) / (shelfCount + 1)))
}

function adjustGeometry(part: PartV2, previous: CabinetPart, next: CabinetPart): PartV2 {
  const { localPosition, dimensions, material } = part
  const preserveOffset = (value: number, oldNominal: number, newNominal: number) =>
    value === oldNominal ? newNominal : value + (newNominal - oldNominal)
  return {
    ...part,
    localPosition: {
      x: preserveOffset(localPosition.x, previous.localPosition.x, next.localPosition.x),
      y: preserveOffset(localPosition.y, previous.localPosition.y, next.localPosition.y),
      z: preserveOffset(localPosition.z, previous.localPosition.z, next.localPosition.z),
    },
    dimensions: {
      width: preserveOffset(dimensions.width, previous.dimensions.width, next.dimensions.width),
      height: preserveOffset(dimensions.height, previous.dimensions.height, next.dimensions.height),
      depth: preserveOffset(dimensions.depth, previous.dimensions.depth, next.dimensions.depth),
    },
    material: material.thickness === previous.material.thickness
      ? { ...material, thickness: next.material.thickness }
      : material,
  }
}

function stockShelfCenters(
  unit: FurnitureUnit,
  shelves: PartV2[],
  structure: Map<string, CabinetPart>,
  params: Record<string, number>,
): Map<string, number> | undefined {
  const { panelThickness: oldThickness } = unit.params
  const oldFreeHeight = freeShelfHeight(unit.params, shelves.length)
  if (oldFreeHeight < 0 || shelves.length > maxGeneratedShelves) return

  // Treat changes to the opening or intersecting shelves as an edited layout.
  for (const role of ['plinth', 'top']) {
    const nominal = structure.get(role)!
    const actual = unit.parts.find((part) => part.role === role)
    if (actual?.kind !== nominal.kind || actual.localPosition.y !== nominal.localPosition.y
      || actual.dimensions.height !== nominal.dimensions.height) return
  }

  const stockShelf = structure.get('shelf-1')!
  const ordered = [...shelves].sort((left, right) => left.localPosition.y - right.localPosition.y)
  const offsets: number[] = []
  for (const [index, shelf] of ordered.entries()) {
    const offset = shelf.localPosition.y - minimumShelfCenter(oldThickness, index)
    if (!/^shelf-[1-9]\d*$/.test(shelf.role) || shelf.thicknessAxis !== 'y'
      || shelf.dimensions.height !== oldThickness || shelf.dimensions.width !== stockShelf.dimensions.width
      || shelf.dimensions.depth !== stockShelf.dimensions.depth || shelf.localPosition.x !== stockShelf.localPosition.x
      || shelf.localPosition.z !== stockShelf.localPosition.z
      || offset < (offsets[index - 1] ?? 0) || offset > oldFreeHeight) return
    offsets.push(offset)
  }

  validateShelfOpening(params, shelves.length)
  const freeHeight = freeShelfHeight(params, shelves.length)
  return new Map(ordered.map((shelf, index) => {
    if (oldFreeHeight === freeHeight && oldThickness === params.panelThickness) return [shelf.id, shelf.localPosition.y]
    const proportion = oldFreeHeight > 0 ? offsets[index] / oldFreeHeight : (index + 1) / (shelves.length + 1)
    const y = minimumShelfCenter(params.panelThickness, index) + freeHeight * proportion
    return [shelf.id, y]
  }))
}

export function resizeCabinet(unit: FurnitureUnit, params: Record<string, number>): Pick<FurnitureUnit, 'parts' | 'params' | 'facadeModules'> {
  if (params.shelfCount !== unit.params.shelfCount) validateShelfCount(params.shelfCount)

  const modules = unit.facadeModules ?? []
  const modulePrefixes = modules.map(({ id }) => `facade-${id}-`)
  const facadeParts = unit.parts.filter((part) => modulePrefixes.some((prefix) => part.role.startsWith(prefix)))
  const structure: FurnitureUnit = {
    ...unit,
    facadeModules: undefined,
    parts: unit.parts.filter((part) => !modulePrefixes.some((prefix) => part.role.startsWith(prefix))),
  }

  // Compare nominal geometry to preserve edits in the parts owned by this instance.
  const previousParts = generateLegacyParts({ ...structure.params, shelfCount: 1 })
  const nextParts = generateLegacyParts({ ...params, shelfCount: 1 })
  const previousByRole = new Map(previousParts.map((part) => [part.role, part]))
  const nextByRole = new Map(nextParts.map((part) => [part.role, part]))
  const previousShelf = previousByRole.get('shelf-1')!
  const nextShelf = nextByRole.get('shelf-1')!
  const oldThickness = structure.params.panelThickness
  const newThickness = params.panelThickness
  const oldOpening = structure.params.height - 2 * oldThickness
  const newOpening = params.height - 2 * newThickness
  const shelves = structure.parts.filter((part) => part.kind === 'shelf')
  const stockCenters = stockShelfCenters(structure, shelves, previousByRole, params)

  const parts = structure.parts.map((part) => {
    if (part.kind === 'shelf') {
      const proportion = (part.localPosition.y - oldThickness) / oldOpening
      const editedY = oldOpening === newOpening && oldThickness === newThickness
        ? part.localPosition.y
        : newThickness + proportion * newOpening
      const resized = /^shelf-[1-9]\d*$/.test(part.role) ? adjustGeometry(part, previousShelf, nextShelf) : part
      return { ...resized, localPosition: { ...resized.localPosition, y: stockCenters?.get(part.id) ?? editedY } }
    }

    const previous = previousByRole.get(part.role)
    const next = nextByRole.get(part.role)
    return previous && next && part.kind === previous.kind
      ? adjustGeometry(part, previous, next)
      : part
  })
  const resizedParams = { ...params, shelfCount: shelves.length }
  const nextUnit: FurnitureUnit = { ...structure, params: resizedParams, parts }
  const nextModules = modules.map((module) => {
    const openingNumber = Number(module.opening.id.match(/^opening-([1-9]\d*)$/)?.[1])
    const opening = getCabinetOpenings(nextUnit)[openingNumber - 1]
    if (!opening) throw new Error('Змініть або видаліть фасад перед таким розміром шафи')
    return { ...module, opening }
  })
  const resizedFacadeParts = nextModules.flatMap((module, index) => {
    const oldModule = modules[index]
    const oldNominal = generateCabinetFacadeParts(unit, oldModule)
    const newNominal = generateCabinetFacadeParts(nextUnit, module)
    return newNominal.flatMap((next) => {
      const previous = oldNominal.find((part) => part.role === next.role)
      const actual = facadeParts.find((part) => part.role === next.role)
      if (!previous || !actual) return [] // Deleted parts stay deleted.
      return [{ ...adjustGeometry(actual, previous, next), id: actual.id }]
    })
  })
  return {
    parts: [...parts, ...resizedFacadeParts],
    params: resizedParams,
    ...(unit.facadeModules === undefined ? {} : { facadeModules: nextModules }),
  }
}

export function createCabinetTemplate(params: CabinetParams): FurnitureProject {
  const parts = generateLegacyParts({ ...params }).map(({ role, name, kind, localPosition, dimensions, material }) => ({
    id: `cabinet-${role}`,
    name, kind, position: localPosition, dimensions, material,
  }))
  return { version: 1, name: cabinetName, parts }
}
