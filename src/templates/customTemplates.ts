import { isPartV2 } from '../domain/migrateProject'
import { cornerBenchName } from '../domain/templates/cornerBench'
import { builtInTemplates } from '../domain/templates/registry'
import { isCabinetFacadeModule } from '../domain/templates/cabinetFacades'
import type { CabinetFacadeModule, FurnitureProjectV2, FurnitureUnit, PartV2 } from '../domain/types'
import { addUnitFromParts } from '../domain/units'
import { CustomTemplateError, type CustomTemplate, type TemplatePart } from './CustomTemplateRepository'

const schemaVersion = 1
const customIdPrefix = 'custom-'

export function normalizeTemplateName(value: string): { name: string; nameKey: string } {
  const name = value.trim().replace(/\s+/gu, ' ').normalize('NFC')
  return { name, nameKey: name.toLowerCase().normalize('NFC') }
}

const builtInNameKeys = new Set(builtInTemplates.map(({ name }) => normalizeTemplateName(name).nameKey))
const legacyCornerBenchNameKey = normalizeTemplateName(cornerBenchName).nameKey

export function validateTemplateName(value: string): ReturnType<typeof normalizeTemplateName> {
  const normalized = normalizeTemplateName(value)
  if (!normalized.name) throw new CustomTemplateError('invalid-name')
  if (builtInNameKeys.has(normalized.nameKey)) throw new CustomTemplateError('built-in')
  return normalized
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function copyTemplatePart(part: TemplatePart): Omit<PartV2, 'id'> {
  const { name, kind, role, localPosition: { x, y, z }, thicknessAxis } = part
  const { width, height, depth } = part.dimensions
  const { id, name: materialName, color, thickness: materialThickness, texture } = part.material
  const { sides, thickness, includedInFinishedSize } = part.edgeBanding
  return {
    name,
    kind,
    role,
    localPosition: { x, y, z },
    ...(part.rotation && { rotation: { ...part.rotation } }),
    ...(part.rotationEdge && { rotationEdge: { ...part.rotationEdge } }),
    ...(part.edgeRotationAngle !== undefined && { edgeRotationAngle: part.edgeRotationAngle }),
    dimensions: { width, height, depth },
    material: { id, name: materialName, color, thickness: materialThickness, ...(texture && { texture: { ...texture } }) },
    thicknessAxis,
    edgeBanding: { sides: [...sides], thickness, includedInFinishedSize },
  }
}

function readPart(value: unknown): TemplatePart {
  const part = isRecord(value) ? { ...value, id: 'snapshot-part' } : undefined
  if (!isPartV2(part)) throw new CustomTemplateError('invalid-snapshot')
  const copy = copyTemplatePart(part)
  Object.freeze(copy.dimensions)
  Object.freeze(copy.material)
  if (copy.material.texture) Object.freeze(copy.material.texture)
  Object.freeze(copy.localPosition)
  if (copy.rotation) Object.freeze(copy.rotation)
  if (copy.rotationEdge) Object.freeze(copy.rotationEdge)
  Object.freeze(copy.edgeBanding.sides)
  Object.freeze(copy.edgeBanding)
  return Object.freeze(copy)
}

function readFacadeModules(value: unknown): readonly CabinetFacadeModule[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every(isCabinetFacadeModule)
    || new Set(value.map(({ id }) => id)).size !== value.length) {
    throw new CustomTemplateError('invalid-snapshot')
  }
  return Object.freeze(value.map((module) => Object.freeze({ ...module, opening: Object.freeze({ ...module.opening }) })))
}

export function readCustomTemplate(value: unknown, persisted = false): CustomTemplate {
  if (!isRecord(value) || !Number.isInteger(value.schemaVersion)) {
    throw new CustomTemplateError('invalid-snapshot')
  }
  if (value.schemaVersion !== schemaVersion) throw new CustomTemplateError('unsupported-version')
  const { id, name, params, parts } = value
  const facadeModules = readFacadeModules(value.facadeModules)
  if (typeof id !== 'string' || !id.startsWith(customIdPrefix) || id.length <= customIdPrefix.length
    || typeof name !== 'string' || !name
    || !isRecord(params) || !Object.values(params).every(Number.isFinite)
    || !Array.isArray(parts)) {
    throw new CustomTemplateError('invalid-snapshot')
  }
  const normalized = normalizeTemplateName(name)
  // The v1 catalog predates the corner bench reservation, so a valid persisted custom ID may already use it.
  const legacyName = persisted && normalized.nameKey === legacyCornerBenchNameKey
  if (normalized.name !== name || (builtInNameKeys.has(normalized.nameKey) && !legacyName)) {
    throw new CustomTemplateError('invalid-snapshot')
  }
  return Object.freeze({
    schemaVersion,
    id,
    name,
    params: Object.freeze({ ...params } as Record<string, number>),
    parts: Object.freeze(Array.from(parts, readPart)),
    ...(facadeModules && { facadeModules }),
  })
}

export function createCustomTemplateSnapshot(name: string, unit: FurnitureUnit): CustomTemplate {
  return readCustomTemplate({
    schemaVersion,
    id: `${customIdPrefix}${crypto.randomUUID()}`,
    name,
    params: unit.params,
    parts: unit.parts,
    ...(unit.facadeModules && { facadeModules: unit.facadeModules }),
  })
}

export function instantiateCustomTemplate(project: FurnitureProjectV2, template: CustomTemplate): FurnitureProjectV2 {
  return addUnitFromParts(project, {
    name: template.name,
    templateId: template.id,
    templateVersion: 1,
    params: { ...template.params },
    parts: template.parts.map(copyTemplatePart),
    ...(template.facadeModules && { facadeModules: structuredClone(template.facadeModules).map((module) => ({ ...module, opening: { ...module.opening } })) }),
  }, `unit-${crypto.randomUUID()}`)
}
