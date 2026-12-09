import { edgeBandingSides, hasValidFinishedPartBounds, hasValidUnitPartBounds, validateEdgeBandingDimensions } from './edgeBanding'
import { createCabinetTemplate } from './templates/cabinet'
import { isCabinetFacadeModule } from './templates/cabinetFacades'
import type { Axis, EdgeBandingSide, FurnitureProject, FurnitureProjectV2, FurnitureUnit, Part, PartV2, Position } from './types'
import { isFinitePosition, validateDimensions } from './validation'
import { partAabb } from '../geometry/aabb'

const invalidFormat = 'Файл має невідомий або пошкоджений формат'
const partKinds: Part['kind'][] = ['panel', 'shelf', 'board', 'back']
const dimensionByAxis = { x: 'width', y: 'height', z: 'depth' } as const
const axes: Axis[] = ['x', 'y', 'z']

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isArrayOf<T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] {
  if (!Array.isArray(value)) return false
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || !isItem(value[index])) return false
  }
  return true
}

function isEdgeBandingSide(value: unknown): value is EdgeBandingSide {
  return edgeBandingSides.some((side) => side === value)
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isMaterialTexture(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!isNonBlank(value.id) || !isPositiveNumber(value.tileMm)) return false
  if (value.rotationDeg !== undefined && ![0, 90, 180, 270].includes(value.rotationDeg as number)) return false
  if (value.kind === 'builtin') return value.dataUrl === undefined
  return value.kind === 'custom' && typeof value.dataUrl === 'string'
    && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value.dataUrl)
}

function hasPartFields(value: unknown): value is Omit<Part, 'position'> {
  if (!isRecord(value)) return false
  const part = value as unknown as Part
  const { material } = part
  return isNonBlank(part.id) && isNonBlank(part.name) && partKinds.includes(part.kind)
    && validateDimensions(part.dimensions).ok && isRecord(material)
    && typeof material.id === 'string' && typeof material.name === 'string'
    && typeof material.color === 'string' && isPositiveNumber(material.thickness)
    && (material.texture === undefined || isMaterialTexture(material.texture))
}

function isLegacyPart(value: unknown): value is Part {
  return hasPartFields(value) && isFinitePosition((value as Part).position)
}

function hasValidRotatedBounds(part: PartV2, offset?: Position): boolean {
  if (!part.rotation && !part.rotationEdge) return true
  try {
    partAabb(part, offset)
    return true
  } catch {
    return false
  }
}

export function isLegacyProject(value: unknown): value is FurnitureProject {
  return isRecord(value) && value.version === 1 && typeof value.name === 'string'
    && isArrayOf(value.parts, isLegacyPart)
}

export function isPartV2(value: unknown): value is PartV2 {
  if (!hasPartFields(value)) return false
  const part = value as PartV2
  const { role, localPosition, thicknessAxis, edgeBanding } = part
  return isNonBlank(role) && isFinitePosition(localPosition) && axes.includes(thicknessAxis)
    && (part.rotation === undefined || isFinitePosition(part.rotation))
    && (part.rotationEdge === undefined || (isRecord(part.rotationEdge)
      && axes.includes(part.rotationEdge.axis as Axis)
      && (part.rotationEdge.first === 'min' || part.rotationEdge.first === 'max')
      && (part.rotationEdge.second === 'min' || part.rotationEdge.second === 'max')))
    && (part.edgeRotationAngle === undefined || (part.rotationEdge !== undefined && Number.isFinite(part.edgeRotationAngle)))
    && (part.materialThicknessOverride === undefined || part.materialThicknessOverride === true)
    && isRecord(edgeBanding) && isArrayOf(edgeBanding.sides, isEdgeBandingSide)
    && new Set(edgeBanding.sides).size === edgeBanding.sides.length
    && typeof edgeBanding.thickness === 'number' && typeof edgeBanding.includedInFinishedSize === 'boolean'
    && validateEdgeBandingDimensions(part).ok && hasValidFinishedPartBounds(part) && hasValidRotatedBounds(part)
}

function isFurnitureUnit(value: unknown): value is FurnitureUnit {
  if (!isRecord(value)) return false
  const unit = value as unknown as FurnitureUnit
  return isNonBlank(unit.id) && isNonBlank(unit.name) && isNonBlank(unit.templateId)
    && Number.isInteger(unit.templateVersion) && unit.templateVersion > 0 && isFinitePosition(unit.position)
    && isRecord(unit.params) && Object.values(unit.params).every(Number.isFinite)
    && (unit.facadeModules === undefined || (isArrayOf(unit.facadeModules, isCabinetFacadeModule)
      && new Set(unit.facadeModules.map(({ id }) => id)).size === unit.facadeModules.length))
    && isArrayOf(unit.parts, isPartV2) && hasValidUnitPartBounds(unit)
    && unit.parts.every((part) => hasValidRotatedBounds(part, unit.position))
}

export function isProjectV2(value: unknown): value is FurnitureProjectV2 {
  if (!isRecord(value) || value.version !== 2 || typeof value.name !== 'string'
    || !isArrayOf(value.units, isFurnitureUnit)
    || !isArrayOf(value.looseParts, isPartV2)) return false

  const ids = value.units.flatMap((unit) => [unit.id, ...unit.parts.map((part) => part.id)])
    .concat(value.looseParts.map((part) => part.id))
  return new Set(ids).size === ids.length
}

function newId(base: string, usedIds: Set<string>): string {
  let id = base
  for (let suffix = 2; usedIds.has(id); suffix += 1) {
    id = base + '-' + suffix
  }
  usedIds.add(id)
  return id
}

function toV2Part(part: Part, localPosition: Position, role: string, thicknessAxis: Axis): PartV2 {
  return {
    id: part.id,
    name: part.name,
    kind: part.kind,
    role,
    localPosition: { ...localPosition },
    dimensions: { ...part.dimensions },
    material: { ...part.material },
    thicknessAxis,
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  }
}

function thicknessAxisForLoosePart(part: Part): Axis {
  return axes.reduce((thinnest, axis) =>
    part.dimensions[dimensionByAxis[axis]] < part.dimensions[dimensionByAxis[thinnest]] ? axis : thinnest,
  )
}

function toLooseParts(parts: Part[], usedIds: Set<string>): PartV2[] {
  const seen = new Set<string>()
  return parts.map((part) => {
    const id = seen.has(part.id) ? newId(part.id, usedIds) : part.id
    seen.add(part.id)
    return toV2Part({ ...part, id }, part.position, id, thicknessAxisForLoosePart(part))
  })
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= 0.000001
}

function getCabinetPartAxis(part: Part): Axis {
  if (part.id === 'cabinet-left' || part.id === 'cabinet-right') return 'x'
  if (part.id === 'cabinet-back' || part.id === 'cabinet-plinth') return 'z'
  return 'y'
}

function inferCabinet(project: FurnitureProject, usedIds: Set<string>): FurnitureUnit | undefined {
  const partsById = new Map(project.parts.map((part) => [part.id, part]))
  const bottom = partsById.get('cabinet-bottom')
  const top = partsById.get('cabinet-top')
  if (!bottom || !top) return

  const { width, depth, height: panelThickness } = top.dimensions
  const height = top.position.y - bottom.position.y + panelThickness
  const position = { ...bottom.position, y: bottom.position.y - panelThickness / 2 }

  // The V1 template defines the required structural roles. Shelves can be moved or resized on their own.
  let structure: Part[]
  try {
    structure = createCabinetTemplate({ width, height, depth, panelThickness, shelfCount: 0 }).parts
  } catch {
    return
  }
  const matchesStructure = structure.every((nominal) => {
    const saved = partsById.get(nominal.id)
    return saved?.kind === nominal.kind && axes.every((axis) => {
      const dimension = dimensionByAxis[axis]
      return near(saved.dimensions[dimension], nominal.dimensions[dimension])
        && near(saved.position[axis], position[axis] + nominal.position[axis])
    })
  })
  if (!matchesStructure) return

  const structuralIds = new Set(structure.map((part) => part.id))
  const parts: PartV2[] = []
  let shelfCount = 0
  for (const part of project.parts) {
    const isStructural = structuralIds.has(part.id)
    const isShelf = part.kind === 'shelf' && /^cabinet-shelf-[1-9]\d*$/.test(part.id)
    if (!isStructural && !isShelf) continue

    const localPosition = {
      x: part.position.x - position.x,
      y: part.position.y - position.y,
      z: part.position.z - position.z,
    }
    // A finite local coordinate can still lose precision when translated back to world space.
    if (!axes.every((axis) => position[axis] + localPosition[axis] === part.position[axis])) {
      if (isStructural) return
      continue
    }

    parts.push(toV2Part(part, localPosition, part.id.slice('cabinet-'.length), getCabinetPartAxis(part)))
    if (isShelf) shelfCount += 1
  }

  return {
    id: newId('cabinet', usedIds),
    name: isNonBlank(project.name) ? project.name : 'Тумбочка',
    templateId: 'cabinet',
    templateVersion: 1,
    position,
    params: { width, height, depth, panelThickness, shelfCount },
    parts,
  }
}

export function migrateProject(value: unknown): FurnitureProjectV2 {
  if (isProjectV2(value)) return value
  if (!isLegacyProject(value)) throw new Error(invalidFormat)

  const usedIds = new Set(value.parts.map((part) => part.id))
  const cabinet = usedIds.size === value.parts.length ? inferCabinet(value, usedIds) : undefined
  const cabinetPartIds = new Set(cabinet?.parts.map((part) => part.id))
  return {
    version: 2,
    name: value.name,
    units: cabinet ? [cabinet] : [],
    looseParts: toLooseParts(value.parts.filter((part) => !cabinetPartIds.has(part.id)), usedIds),
  }
}
