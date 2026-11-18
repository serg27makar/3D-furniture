import { isLegacyProject, migrateProject } from '../domain/migrateProject'
import type { FurnitureProject, FurnitureProjectV2 } from '../domain/types'

type ProjectFileResult<Project> = { ok: true; project: Project } | { ok: false; message: string }

export type ParseResult = ProjectFileResult<FurnitureProject>
export type ParseResultV2 = ProjectFileResult<FurnitureProjectV2>

export function serializeProject(project: FurnitureProject | FurnitureProjectV2): string {
  return JSON.stringify(project, null, 2)
}

export function parseProject(json: string): ParseResult {
  try {
    const value: unknown = JSON.parse(json)
    if (!isLegacyProject(value) || new Set(value.parts.map((part) => part.id)).size !== value.parts.length) {
      return { ok: false, message: 'Файл має невідомий або пошкоджений формат' }
    }
    return { ok: true, project: value }
  } catch {
    return { ok: false, message: 'Не вдалося прочитати JSON' }
  }
}

export function parseProjectV2(json: string): ParseResultV2 {
  try {
    const value: unknown = JSON.parse(json)
    return { ok: true, project: migrateProject(value) }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof SyntaxError ? 'Не вдалося прочитати JSON' : 'Файл має невідомий або пошкоджений формат',
    }
  }
}
