import type { FurnitureProject, Part } from '../domain/types'
import { isFinitePosition, validateDimensions } from '../domain/validation'

export function addPart(project: FurnitureProject, part: Part): FurnitureProject {
  if (!validateDimensions(part.dimensions).ok || !isFinitePosition(part.position)) throw new Error('Некоректна деталь')
  if (project.parts.some((existing) => existing.id === part.id)) throw new Error('ID деталі вже існує')
  return { ...project, parts: [...project.parts, part] }
}

export function removePart(project: FurnitureProject, id: string): FurnitureProject {
  if (!project.parts.some((part) => part.id === id)) return project
  return { ...project, parts: project.parts.filter((part) => part.id !== id) }
}

export function updatePart(project: FurnitureProject, id: string, patch: Partial<Omit<Part, 'id'>>): FurnitureProject {
  const current = project.parts.find((part) => part.id === id)
  if (!current) return project
  const updated: Part = { ...current, ...patch }
  if (!validateDimensions(updated.dimensions).ok || !isFinitePosition(updated.position)) throw new Error('Некоректні параметри деталі')
  return { ...project, parts: project.parts.map((part) => (part.id === id ? updated : part)) }
}
