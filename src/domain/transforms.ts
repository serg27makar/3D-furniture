import { getFinishedPartBounds, getFinishedUnitBounds } from './edgeBanding'
import { isPartV2 } from './migrateProject'
import { resizeCornerBenchEnvelope } from './templates/cornerBench'
import { getTemplate } from './templates/registry'
import type { Axis, FurnitureProjectV2, PartV2, Position, Selection } from './types'
import { moveUnit, resizeUnit } from './units'
import { isFinitePosition } from './validation'

export { moveUnit, resizeUnit }

export type PartSelection = Extract<Selection, { type: 'part' }>
export type PartFace = { axis: Axis; side: 'min' | 'max' }

const dimensionByAxis = { x: 'width', y: 'height', z: 'depth' } as const

function updatePart(
  project: FurnitureProjectV2,
  { unitId, partId }: PartSelection,
  update: (part: PartV2) => PartV2,
): FurnitureProjectV2 {
  const unit = unitId === undefined ? undefined : project.units.find((candidate) => candidate.id === unitId)
  if (unitId !== undefined && !unit) return project
  const parts = unit?.parts ?? project.looseParts
  const index = parts.findIndex((part) => part.id === partId)
  if (index === -1) return project

  const nextPart = update(parts[index])
  if (nextPart === parts[index]) return project
  const updated = [...parts]
  updated[index] = nextPart
  if (!unit) return { ...project, looseParts: updated }
  return { ...project, units: project.units.map((candidate) => candidate === unit ? { ...unit, parts: updated } : candidate) }
}

export function movePart(project: FurnitureProjectV2, selection: PartSelection, position: Position): FurnitureProjectV2 {
  if (!isFinitePosition(position)) throw new Error('Некоректне положення деталі')
  return updatePart(project, selection, (part) => {
    const { x, y, z } = part.localPosition
    if (position.x === x && position.y === y && position.z === z) return part
    return { ...part, localPosition: { ...position } }
  })
}

interface AxisInterval {
  min: number
  max: number
}

function fitPartToEnvelope(
  part: PartV2, original: PartV2, face: PartFace, start: AxisInterval, target: AxisInterval, tolerance: number,
): PartV2 {
  const { axis, side } = face
  const originalBounds = getFinishedPartBounds(original)
  const bounds = getFinishedPartBounds(part)
  const atMin = originalBounds.min[axis] === start.min
  const atMax = originalBounds.max[axis] === start.max
  const minShift = target.min - bounds.min[axis]
  const maxShift = target.max - bounds.max[axis]
  let dimensionChange = 0
  let shift: number

  if (atMin && atMax && part.thicknessAxis !== axis) {
    dimensionChange = maxShift - minShift
    shift = minShift + dimensionChange / 2
  } else {
    // Fit single-face parts to their edge, and keep a thickness-spanning part on the stationary side.
    if (minShift - maxShift > tolerance) throw new Error('Габарит не вміщує наявну деталь')
    if (atMin && (!atMax || side === 'max')) shift = minShift
    else if (atMax) shift = maxShift
    else shift = Math.min(maxShift, Math.max(minShift, 0))
  }
  if (shift === 0 && dimensionChange === 0) return part

  const dimension = dimensionByAxis[axis]
  const fitted = {
    ...part,
    localPosition: { ...part.localPosition, [axis]: part.localPosition[axis] + shift },
    dimensions: dimensionChange === 0
      ? part.dimensions
      : { ...part.dimensions, [dimension]: part.dimensions[dimension] + dimensionChange },
  }
  if (!isPartV2(fitted)) throw new Error('Габарит залишає некоректні розміри деталі')
  return fitted
}

// Regenerate the nominal layout in proportion to the actual span, then align the parts that define its faces.
export function resizeUnitFace(project: FurnitureProjectV2, unitId: string, face: PartFace, delta: number): FurnitureProjectV2 {
  const { axis, side } = face
  const index = project.units.findIndex((unit) => unit.id === unitId)
  if (index === -1 || delta === 0) return project
  const unit = project.units[index]
  const bounds = getFinishedUnitBounds(unit.parts)
  if (!bounds) return project

  const start = { min: bounds.min[axis], max: bounds.max[axis] }
  const span = start.max - start.min
  const spanChange = side === 'max' ? delta : -delta
  const targetSpan = span + spanChange
  if (!Number.isFinite(targetSpan) || span <= 0 || targetSpan <= 0) throw new Error('Некоректні габарити меблів')

  const template = getTemplate(unit.templateId, unit.templateVersion)
  const param = template?.resizeParams[axis]
  if (!param || !Number.isFinite(unit.params[param])) throw new Error('Розмір цієї одиниці не змінюється')
  const stationarySide = side === 'max' ? 'min' : 'max'
  const anchor = start[stationarySide]
  if (template?.id === 'corner-bench') {
    const units = [...project.units]
    units[index] = resizeCornerBenchEnvelope(unit, { axis, parameter: param, stationarySide, anchor, spanChange, targetSpan })
    return { ...project, units }
  }

  // Preserve the unit origin's fractional position relative to the anchored face.
  const offset = -spanChange * (anchor / span)
  const target = {
    min: start.min + (side === 'min' ? delta : 0) - offset,
    max: start.max + (side === 'max' ? delta : 0) - offset,
  }
  const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(target.min), Math.abs(target.max))
  const nominalSize = unit.params[param]
  const resized = resizeUnit(project, unitId, { [param]: nominalSize + spanChange * (nominalSize / span) })
  const next = resized.units[index]
  if (next.params.panelThickness !== unit.params.panelThickness) {
    throw new Error('Товщина плити змінюється у властивостях')
  }

  const originals = new Map(unit.parts.map((part) => [part.id, part]))
  const parts = next.parts.map((part) => {
    const original = originals.get(part.id)
    if (!original) return part
    const thickness = dimensionByAxis[original.thicknessAxis]
    if (part.thicknessAxis !== original.thicknessAxis || part.dimensions[thickness] !== original.dimensions[thickness]
      || part.material.thickness !== original.material.thickness) {
      throw new Error('Товщина плити змінюється у властивостях')
    }
    return fitPartToEnvelope(part, original, face, start, target, tolerance)
  })
  const fitted = getFinishedUnitBounds(parts)
  if (!fitted || Math.abs(fitted.min[axis] - target.min) > tolerance || Math.abs(fitted.max[axis] - target.max) > tolerance) {
    throw new Error('Товщина або розміри наявних деталей обмежують габарити меблів')
  }

  const position = { ...unit.position, [axis]: unit.position[axis] + offset }
  if (!isFinitePosition(position)) throw new Error('Некоректне положення меблів')
  const units = [...resized.units]
  units[index] = { ...next, parts, position }
  return { ...resized, units }
}

// Delta is the signed displacement of the moving face along the axis, in millimeters.
export function resizePartFace(project: FurnitureProjectV2, selection: PartSelection, { axis, side }: PartFace, delta: number): FurnitureProjectV2 {
  return updatePart(project, selection, (part) => {
    if (axis === part.thicknessAxis || delta === 0) return part
    const dimension = dimensionByAxis[axis]
    const updated = {
      ...part,
      dimensions: { ...part.dimensions, [dimension]: part.dimensions[dimension] + (side === 'max' ? delta : -delta) },
      localPosition: { ...part.localPosition, [axis]: part.localPosition[axis] + delta / 2 },
    }
    if (!isPartV2(updated)) throw new Error('Некоректні розміри деталі')
    return updated
  })
}
