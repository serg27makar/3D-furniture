import { isPartV2 } from './migrateProject'
import { getTemplate } from './templates/registry'
import type { FurnitureProjectV2, FurnitureUnit, PartV2, Position } from './types'
import { isFinitePosition } from './validation'

const placementClearance = 100
const placementGrid = 10
const origin = { x: 0, y: 0, z: 0 }
type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number }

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

function partFootprint(part: Omit<PartV2, 'id'>, offset: Position): Footprint {
  const { localPosition, dimensions, edgeBanding, thicknessAxis } = part
  const x = localPosition.x + offset.x
  const z = localPosition.z + offset.z
  const { sides, thickness, includedInFinishedSize } = edgeBanding
  const edge = (side: PartV2['edgeBanding']['sides'][number]) =>
    !includedInFinishedSize && sides.includes(side) ? thickness : 0
  return {
    minX: x - dimensions.width / 2 - (thicknessAxis === 'x' ? 0 : edge('minU')),
    maxX: x + dimensions.width / 2 + (thicknessAxis === 'x' ? 0 : edge('maxU')),
    minZ: z - dimensions.depth / 2 - (thicknessAxis === 'z' ? 0 : edge('minV')),
    maxZ: z + dimensions.depth / 2 + (thicknessAxis === 'z' ? 0 : edge('maxV')),
  }
}

function union(left: Footprint, right: Footprint): Footprint {
  return {
    minX: Math.min(left.minX, right.minX),
    maxX: Math.max(left.maxX, right.maxX),
    minZ: Math.min(left.minZ, right.minZ),
    maxZ: Math.max(left.maxZ, right.maxZ),
  }
}

function footprint(parts: Omit<PartV2, 'id'>[], offset: Position): Footprint | undefined {
  if (parts.length === 0) return
  return parts.map((part) => partFootprint(part, offset)).reduce(union)
}

function nearestFreeZ(blocked: Footprint[], x: number, anchorZ: number): number {
  const snappedZ = Math.round(anchorZ / placementGrid) * placementGrid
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
  return anchorZ - minZ < maxZ - anchorZ ? minZ : maxZ
}

function findFreePosition(project: FurnitureProjectV2, parts: PartV2[], sourcePosition?: Position): Position {
  const localBounds = footprint(parts, origin)
  const obstacles = project.units.map((unit) => footprint(unit.parts, unit.position))
    .filter((bounds) => bounds !== undefined)
    .concat(project.looseParts.map((part) => partFootprint(part, origin)))
  if (!localBounds || obstacles.length === 0) {
    const { x, y, z } = sourcePosition ?? origin
    return { x: Math.round(x / placementGrid) * placementGrid, y, z: Math.round(z / placementGrid) * placementGrid }
  }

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
  const snappedX = Math.round(anchor.x / placementGrid) * placementGrid
  const xs = new Set([snappedX, ...blocked.flatMap((bounds) => [bounds.maxX, bounds.minX])])
  let best: Position | undefined
  let shortestDistance = Infinity
  for (const x of xs) {
    if (!Number.isFinite(x) || Math.abs(x - anchor.x) >= shortestDistance) continue
    const z = nearestFreeZ(blocked, x, anchor.z)
    const distance = Math.hypot(x - anchor.x, z - anchor.z)
    if (distance < shortestDistance) {
      shortestDistance = distance
      best = { x, y: anchor.y, z }
    }
  }
  if (!best) throw new Error('Не вдалося знайти вільне місце для меблів')
  return best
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
    position: findFreePosition(project, parts),
  }
  return { ...project, units: [...project.units, unit] }
}

export function duplicateUnit(project: FurnitureProjectV2, unitId: string): FurnitureProjectV2 {
  const source = project.units.find((unit) => unit.id === unitId)
  if (!source) return project
  const ids = projectEntityIds(project)
  const unit = structuredClone(source)
  unit.id = reserveId(ids, unit.templateId)
  unit.name = uniqueName(project, source.name)
  for (const part of unit.parts) part.id = reserveId(ids, `${unit.id}-${part.role}`)
  unit.position = findFreePosition(project, unit.parts, source.position)
  return { ...project, units: [...project.units, unit] }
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
