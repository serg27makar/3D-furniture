import type { FurnitureProject, Part } from '../domain/types'
import { isFinitePosition, validateDimensions } from '../domain/validation'

export type ParseResult = { ok: true; project: FurnitureProject } | { ok: false; message: string }

export function serializeProject(project: FurnitureProject): string {
  return JSON.stringify(project, null, 2)
}

function isPart(value: unknown): value is Part {
  if (!value || typeof value !== 'object') return false
  const part = value as Part
  const material = part.material
  return typeof part.id === 'string' && part.id.trim().length > 0
    && typeof part.name === 'string' && part.name.trim().length > 0
    && ['panel', 'shelf', 'board', 'back'].includes(part.kind)
    && validateDimensions(part.dimensions).ok && isFinitePosition(part.position)
    && !!material && typeof material.id === 'string' && typeof material.name === 'string'
    && typeof material.color === 'string' && Number.isFinite(material.thickness) && material.thickness > 0
}

export function parseProject(json: string): ParseResult {
  try {
    const value = JSON.parse(json) as FurnitureProject
    const ids = Array.isArray(value?.parts) ? value.parts.map((part) => (part as Part)?.id) : []
    if (value?.version !== 1 || typeof value.name !== 'string' || !Array.isArray(value.parts) || !value.parts.every(isPart) || new Set(ids).size !== ids.length) {
      return { ok: false, message: 'Файл має невідомий або пошкоджений формат' }
    }
    return { ok: true, project: value }
  } catch {
    return { ok: false, message: 'Не вдалося прочитати JSON' }
  }
}
