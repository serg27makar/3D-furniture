import { getFinishedPartBounds, getFinishedUnitBounds } from './edgeBanding'
import { isPartV2, isProjectV2 } from './migrateProject'
import { getTemplate } from './templates/registry'
import type { FurnitureProjectV2, FurnitureUnit, PartV2, Position } from './types'
import { hasFiniteOrderedBounds, isFinitePosition, translateBounds } from './validation'

const placementClearance = 100
const placementGrid = 10
const origin = { x: 0, y: 0, z: 0 }
type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number }
type OffsetRange = { min: number; max: number }

export function projectEntityIds(project: FurnitureProjectV2): Set<string> {
  return new Set(project.units.flatMap((unit) => [unit.id, ...unit.parts.map((part) => part.id)])
    .concat(project.looseParts.map((part) => part.id)))
}

export function reserveId(used: Set<string>, base: string): string {
  let id = base
  for (let index = 2; used.has(id); index += 1) id = `${base}-${index}`
  used.add(id)
  return id
}

function uniqueName(project: FurnitureProjectV2, base: string): string {
  const names = new Set(project.units.map((unit) => unit.name))
  let name = base
  for (let index = 2; names.has(name); index += 1) name = `${base} ${index}`
  return name
}

function footprint({ min, max }: ReturnType<typeof getFinishedPartBounds>): Footprint {
  return { minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z }
}

function union(left: Footprint, right: Footprint): Footprint {
  return {
    minX: Math.min(left.minX, right.minX),
    maxX: Math.max(left.maxX, right.maxX),
    minZ: Math.min(left.minZ, right.minZ),
    maxZ: Math.max(left.maxZ, right.maxZ),
  }
}

function unitFootprint({ parts, position }: FurnitureUnit): Footprint | undefined {
  const bounds = getFinishedUnitBounds(parts)
  if (bounds) return footprint(translateBounds(bounds, position))
}

function gridOffsetRange(min: number, max: number): OffsetRange {
  // Reserve enough finite coordinate range to translate both finished endpoints.
  const minimum = -Number.MAX_VALUE - Math.min(0, min)
  const maximum = Number.MAX_VALUE - Math.max(0, max)
  return {
    min: Math.ceil(minimum / placementGrid) * placementGrid,
    max: Math.floor(maximum / placementGrid) * placementGrid,
  }
}

function snapOffset(value: number, { min, max }: OffsetRange): number {
  const snapped = Math.round(value / placementGrid) * placementGrid
  return Math.max(min, Math.min(max, snapped))
}

function nearestFreeZ(blocked: Footprint[], x: number, anchorZ: number, allowedZ: OffsetRange): number | undefined {
  const snappedZ = snapOffset(anchorZ, allowedZ)
  let minZ = -Infinity
  let maxZ = -Infinity
  for (const obstacle of blocked) {
    if (x <= obstacle.minX || x >= obstacle.maxX) continue
    if (obstacle.minZ >= maxZ) {
      if (minZ < snappedZ && snappedZ < maxZ) break
      if (obstacle.minZ >= snappedZ) return snappedZ
      minZ = obstacle.minZ
    }
    maxZ = Math.max(maxZ, obstacle.maxZ)
  }
  if (minZ >= snappedZ || maxZ <= snappedZ) return snappedZ
  if (minZ < allowedZ.min) return maxZ <= allowedZ.max ? maxZ : undefined
  if (maxZ > allowedZ.max) return minZ
  return anchorZ - minZ < maxZ - anchorZ ? minZ : maxZ
}

function findFreePosition(project: FurnitureProjectV2, parts: PartV2[], sourcePosition?: Position): Position {
  const finishedBounds = getFinishedUnitBounds(parts)
  const allowedX = gridOffsetRange(finishedBounds?.min.x ?? 0, finishedBounds?.max.x ?? 0)
  const allowedZ = gridOffsetRange(finishedBounds?.min.z ?? 0, finishedBounds?.max.z ?? 0)
  const obstacles = project.units.map(unitFootprint)
    .filter((bounds) => bounds !== undefined)
    .concat(project.looseParts.map((part) => footprint(getFinishedPartBounds(part))))
  if (!finishedBounds || obstacles.length === 0) {
    const { x, y, z } = sourcePosition ?? origin
    return { x: snapOffset(x, allowedX), y, z: snapOffset(z, allowedZ) }
  }

  const localBounds = footprint(finishedBounds)
  const scene = obstacles.reduce(union)
  const anchor = sourcePosition ?? {
    x: Math.min(scene.maxX, Math.max(scene.minX, origin.x)),
    y: origin.y,
    z: Math.min(scene.maxZ, Math.max(scene.minZ, origin.z)),
  }

  // Snap the padded rectangle edges outward. This excludes the same grid points
  // as the exact bounds and finds the nearest free one without scanning empty cells.
  const blocked = obstacles.map((bounds) => ({
    minX: Math.floor((bounds.minX - localBounds.maxX - placementClearance) / placementGrid) * placementGrid,
    maxX: Math.ceil((bounds.maxX - localBounds.minX + placementClearance) / placementGrid) * placementGrid,
    minZ: Math.floor((bounds.minZ - localBounds.maxZ - placementClearance) / placementGrid) * placementGrid,
    maxZ: Math.ceil((bounds.maxZ - localBounds.minZ + placementClearance) / placementGrid) * placementGrid,
  })).sort((a, b) => a.minZ - b.minZ)
  const snappedX = snapOffset(anchor.x, allowedX)
  const xs = new Set([snappedX, ...blocked.flatMap((bounds) => [bounds.maxX, bounds.minX])])
  let best: Position | undefined
  let shortestDistance = Infinity
  for (const x of xs) {
    if (x < allowedX.min || x > allowedX.max || Math.abs(x - anchor.x) >= shortestDistance) continue
    const z = nearestFreeZ(blocked, x, anchor.z, allowedZ)
    if (z === undefined) continue
    const candidate = { x, y: anchor.y, z }
    if (!hasFiniteOrderedBounds(translateBounds(finishedBounds, candidate))) continue
    const distance = Math.hypot(x - anchor.x, z - anchor.z)
    if (distance < shortestDistance) {
      shortestDistance = distance
      best = candidate
    }
  }
  if (!best) throw new Error('Не вдалося знайти вільне місце для меблів')
  return best
}

function appendUnit(project: FurnitureProjectV2, unit: FurnitureUnit): FurnitureProjectV2 {
  const next = { ...project, units: [...project.units, unit] }
  if (!isProjectV2(next)) throw new Error('Розміщення меблів створило некоректний проєкт')
  return next
}

export function addUnit(project: FurnitureProjectV2, templateId: string, overrides: Record<string, number> = {}): FurnitureProjectV2 {
  const template = getTemplate(templateId)
  if (!template) throw new Error('Шаблон не знайдено')
  const params = { ...template.defaultParams, ...overrides }
  if (!Object.values(params).every(Number.isFinite)) throw new Error('Некоректні параметри шаблону')
  template.validate(params)
  return addUnitFromParts(project, {
    name: template.name,
    templateId: template.id,
    templateVersion: template.version,
    params,
    parts: template.generate(params),
  })
}

type UnitBlueprint = Omit<FurnitureUnit, 'id' | 'position' | 'parts'> & { parts: Omit<PartV2, 'id'>[] }

export function addUnitFromParts(
  project: FurnitureProjectV2,
  blueprint: UnitBlueprint,
  idBase = blueprint.templateId,
): FurnitureProjectV2 {
  const ids = projectEntityIds(project)
  const id = reserveId(ids, idBase)
  const parts = blueprint.parts.map((part) => ({
    ...structuredClone(part), id: reserveId(ids, `${id}-${part.role}`),
  }))
  if (!parts.every(isPartV2)) throw new Error('Шаблон створив некоректну деталь')
  const unit: FurnitureUnit = {
    id,
    name: uniqueName(project, blueprint.name),
    templateId: blueprint.templateId,
    templateVersion: blueprint.templateVersion,
    params: { ...blueprint.params },
    parts,
    ...(blueprint.facadeModules && { facadeModules: structuredClone(blueprint.facadeModules) }),
    position: findFreePosition(project, parts),
  }
  return appendUnit(project, unit)
}

export function duplicateUnit(project: FurnitureProjectV2, unitId: string): FurnitureProjectV2 {
  const source = project.units.find((unit) => unit.id === unitId)
  if (!source) return project
  const ids = projectEntityIds(project)
  const unit = structuredClone(source)
  const idBase = getTemplate(unit.templateId) ? unit.templateId : `unit-${crypto.randomUUID()}`
  unit.id = reserveId(ids, idBase)
  unit.name = uniqueName(project, source.name)
  for (const part of unit.parts) part.id = reserveId(ids, `${unit.id}-${part.role}`)
  unit.position = findFreePosition(project, unit.parts, source.position)
  return appendUnit(project, unit)
}

export function removeUnit(project: FurnitureProjectV2, unitId: string): FurnitureProjectV2 {
  const units = project.units.filter((unit) => unit.id !== unitId)
  return units.length === project.units.length ? project : { ...project, units }
}

function updateUnit(project: FurnitureProjectV2, unitId: string, update: (unit: FurnitureUnit) => FurnitureUnit): FurnitureProjectV2 {
  const index = project.units.findIndex((unit) => unit.id === unitId)
  if (index === -1) return project
  const unit = project.units[index]
  const updated = update(unit)
  if (updated === unit) return project
  const units = [...project.units]
  units[index] = updated
  return { ...project, units }
}

export function moveUnit(project: FurnitureProjectV2, unitId: string, position: Position): FurnitureProjectV2 {
  if (!isFinitePosition(position)) throw new Error('Некоректне положення меблів')
  return updateUnit(project, unitId, (unit) => {
    const { x, y, z } = unit.position
    if (position.x === x && position.y === y && position.z === z) return unit
    return { ...unit, position: { ...position } }
  })
}

export function resizeUnit(project: FurnitureProjectV2, unitId: string, overrides: Record<string, number>): FurnitureProjectV2 {
  return updateUnit(project, unitId, (unit) => {
    const template = getTemplate(unit.templateId, unit.templateVersion)
    if (!template) throw new Error('Шаблон меблів недоступний')
    const params = { ...unit.params, ...overrides }
    if (!Object.values(params).every(Number.isFinite)) throw new Error('Некоректні параметри шаблону')
    if (Object.entries(overrides).every(([key, value]) => unit.params[key] === value)) return unit
    const resized = template.resize(unit, params)
    if (!resized.parts.every(isPartV2)) {
      throw new Error('Зміна габаритів залишає некоректні розміри деталі')
    }
    return { ...unit, ...resized }
  })
}
