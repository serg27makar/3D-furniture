import { defaultMaterial, lightFabric } from '../../editor/factories'
import { axes } from '../../geometry/aabb'
import { calculateFinishedSize, getFinishedPartBounds, getFinishedUnitBounds, validateEdgeBandingDimensions } from '../edgeBanding'
import { isPartV2 } from '../migrateProject'
import type { Axis, Dimensions, FurnitureUnit, Material, PartV2, Position } from '../types'
import { hasFiniteOrderedBounds, hasRepresentableSpans, roundoffLimit, translateBounds } from '../validation'

export const cornerBenchName = 'Кутова лавка'
export const cornerBenchDefaultParams = Object.freeze({
  leftLength: 1320,
  rightLength: 1400,
  depth: 500,
  seatHeight: 500,
  totalHeight: 950,
  legClearance: 220,
  plinthRecess: 330,
  panelThickness: 18,
  cushionThickness: 80,
  backThickness: 80,
})

const wood = Object.freeze({ ...defaultMaterial })
const fabric = lightFabric
const invalidBounds = 'Габарити кутової лавки поза допустимим діапазоном'
const invalidEnvelope = 'Наявні деталі кутової лавки не вміщуються в задані габарити'
const dimensionByAxis = { x: 'width', y: 'height', z: 'depth' } as const
type CornerBenchPart = Omit<PartV2, 'id'>
type PartBounds = ReturnType<typeof getFinishedPartBounds>

function axisSizes({ width, height, depth }: Dimensions): Position {
  return { x: width, y: height, z: depth }
}

function boundsScale({ min, max }: PartBounds, axis: Axis): number {
  return Math.max(Math.abs(min[axis]), Math.abs(max[axis]))
}

function matchesFaces(resolved: PartBounds, intended: PartBounds, features: Position, offset?: Position): boolean {
  return axes.every((axis) => {
    const tolerance = roundoffLimit(features[axis], boundsScale(resolved, axis), boundsScale(intended, axis), Math.abs(offset?.[axis] ?? 0))
    return Math.abs(resolved.min[axis] - intended.min[axis]) <= tolerance
      && Math.abs(resolved.max[axis] - intended.max[axis]) <= tolerance
  })
}

export function generateCornerBenchParts(params: Readonly<Record<string, number>>): CornerBenchPart[] {
  if (Object.keys(cornerBenchDefaultParams).some((key) => !Number.isFinite(params[key]))
    || !Object.values(params).every(Number.isFinite)) {
    throw new Error('Параметри кутової лавки мають бути скінченними числами')
  }
  const {
    leftLength, rightLength, depth, seatHeight, totalHeight, legClearance,
    plinthRecess, panelThickness: panel, cushionThickness: cushion, backThickness: back,
  } = params
  // Measure from the junction of the walls, then center the footprint on the unit's X/Z origin.
  function part(
    role: string, name: string, kind: PartV2['kind'], thicknessAxis: Axis,
    [x, y, z]: [number, number, number], [width, height, partDepth]: [number, number, number],
    material: Omit<Material, 'thickness'> = wood,
  ) {
    const size = { x: width, y: height, z: partDepth }
    const min = { x: x - rightLength / 2, y, z: z - leftLength / 2 }
    const max = { x: min.x + width, y: y + height, z: min.z + partDepth }
    const result: CornerBenchPart = {
      role, name, kind, thicknessAxis,
      localPosition: { x: min.x + width / 2, y: y + height / 2, z: min.z + partDepth / 2 },
      dimensions: { width, height, depth: partDepth },
      material: { ...material, thickness: size[thicknessAxis] },
      edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
    }
    return { part: result, size, intended: { min, max }, resolved: getFinishedPartBounds(result) }
  }

  const seatBottom = seatHeight - cushion
  const baseBottom = seatBottom - panel
  const supportHeight = baseBottom - legClearance
  const backHeight = totalHeight - seatHeight
  const rightSpan = rightLength - depth
  const leftSpan = leftLength - depth
  const plinthFace = depth - plinthRecess
  const supportDepth = depth - 2 * panel
  const backFace = panel + back

  if (panel <= 0 || cushion <= 0 || back <= 0 || legClearance <= 0) {
    throw new Error('Товщина деталей і просвіт для ніг мають бути додатними')
  }
  if (rightSpan <= 2 * panel || leftSpan <= 2 * panel || supportDepth <= 0 || depth <= backFace) {
    throw new Error('Довжини або глибина крил не залишають місця для опор і спинок')
  }
  if (supportHeight <= 0 || backHeight <= 0) {
    throw new Error('Замала висота для просвіту, основи сидіння, подушок або спинок')
  }
  if (plinthRecess < 0 || plinthRecess > depth - panel) {
    throw new Error('Заглиблення цоколя має залишати цоколь у межах глибини лавки')
  }

  const parts = [
    part('seat-base-corner', 'Основа кутового сидіння', 'panel', 'y', [0, baseBottom, 0], [depth, panel, depth]),
    part('seat-base-right', 'Основа правого сидіння', 'panel', 'y', [depth, baseBottom, 0], [rightSpan, panel, depth]),
    part('seat-base-left', 'Основа лівого сидіння', 'panel', 'y', [0, baseBottom, depth], [depth, panel, leftSpan]),
    part('seat-cushion-corner', 'Кутова подушка сидіння', 'board', 'y', [0, seatBottom, 0], [depth, cushion, depth], fabric),
    part('seat-cushion-right', 'Права подушка сидіння', 'board', 'y', [depth, seatBottom, 0], [rightSpan, cushion, depth], fabric),
    part('seat-cushion-left', 'Ліва подушка сидіння', 'board', 'y', [0, seatBottom, depth], [depth, cushion, leftSpan], fabric),

    // Butt the two perpendicular panels and cushions at the corner without overlapping their volumes.
    part('back-panel-corner-right', 'Права панель кутової спинки', 'back', 'z',
      [0, seatHeight, 0], [depth, backHeight, panel]),
    part('back-panel-corner-left', 'Ліва панель кутової спинки', 'back', 'x',
      [0, seatHeight, panel], [panel, backHeight, depth - panel]),
    part('back-panel-right', 'Панель правої спинки', 'back', 'z',
      [depth, seatHeight, 0], [rightSpan, backHeight, panel]),
    part('back-panel-left', 'Панель лівої спинки', 'back', 'x',
      [0, seatHeight, depth], [panel, backHeight, leftSpan]),
    part('back-cushion-corner-right', 'Права м’яка частина кутової спинки', 'back', 'z',
      [panel, seatHeight, panel], [depth - panel, backHeight, back], fabric),
    part('back-cushion-corner-left', 'Ліва м’яка частина кутової спинки', 'back', 'x',
      [panel, seatHeight, backFace], [back, backHeight, depth - backFace], fabric),
    part('back-cushion-right', 'Права м’яка спинка', 'back', 'z',
      [depth, seatHeight, panel], [rightSpan, backHeight, back], fabric),
    part('back-cushion-left', 'Ліва м’яка спинка', 'back', 'x',
      [panel, seatHeight, depth], [back, backHeight, leftSpan], fabric),

    part('rear-right', 'Права задня опора', 'panel', 'z', [0, legClearance, 0], [rightLength, supportHeight, panel]),
    part('rear-left', 'Ліва задня опора', 'panel', 'x', [0, legClearance, panel], [panel, supportHeight, leftLength - panel]),
    part('front-right', 'Права передня опора', 'panel', 'z',
      [depth, legClearance, depth - panel], [rightSpan, supportHeight, panel]),
    part('front-left', 'Ліва передня опора', 'panel', 'x',
      [depth - panel, legClearance, depth], [panel, supportHeight, leftSpan]),
    part('end-right', 'Права торцева опора', 'panel', 'x',
      [rightLength - panel, legClearance, panel], [panel, supportHeight, supportDepth]),
    part('end-left', 'Ліва торцева опора', 'panel', 'z',
      [panel, legClearance, leftLength - panel], [supportDepth, supportHeight, panel]),
    part('intermediate-right', 'Права проміжна опора', 'panel', 'x',
      [depth + (rightSpan / 2 - panel), legClearance, panel], [panel, supportHeight, supportDepth]),
    part('intermediate-left', 'Ліва проміжна опора', 'panel', 'z',
      [panel, legClearance, depth + (leftSpan / 2 - panel)], [supportDepth, supportHeight, panel]),
    part('plinth-right', 'Правий цоколь', 'panel', 'z', [0, 0, plinthFace - panel], [rightLength, legClearance, panel]),
    part('plinth-left', 'Лівий цоколь', 'panel', 'x',
      [plinthFace - panel, 0, plinthFace], [panel, legClearance, leftLength - plinthFace]),
  ]
  // A shared face can be set by a much thinner piece than the one whose bounds we are reconstructing.
  const features = {
    x: Math.min(...parts.map(({ size }) => size.x)),
    y: Math.min(...parts.map(({ size }) => size.y)),
    z: Math.min(...parts.map(({ size }) => size.z)),
  }
  for (const [index, { intended, size, resolved: first }] of parts.entries()) {
    if (!hasRepresentableSpans(first, size) || !matchesFaces(first, intended, features)) throw new Error(invalidBounds)
    for (const { resolved: second } of parts.slice(index + 1)) {
      const intersects = axes.every((axis) => {
        const overlap = Math.min(first.max[axis], second.max[axis]) - Math.max(first.min[axis], second.min[axis])
        return overlap > roundoffLimit(features[axis], boundsScale(first, axis), boundsScale(second, axis))
      })
      if (intersects) throw new Error(invalidBounds)
    }
  }
  return parts.map(({ part }) => part)
}

export function validateCornerBenchParams(params: Readonly<Record<string, number>>): void {
  generateCornerBenchParts(params)
}

function supportPosition(part: PartV2, stock: CornerBenchPart, previous: FurnitureUnit['params'], next: FurnitureUnit['params']): Position {
  if (part.role !== 'intermediate-right' && part.role !== 'intermediate-left') return stock.localPosition
  const right = part.role === 'intermediate-right'
  const [along, across] = right ? ['x', 'z'] as const : ['z', 'x'] as const
  const [length, otherLength] = right ? ['rightLength', 'leftLength'] as const : ['leftLength', 'rightLength'] as const
  // The center can travel from the start of the arm to the end panel, allowing half its thickness at each end.
  const oldStart = previous.depth + previous.panelThickness / 2 - previous[length] / 2
  const newStart = next.depth + next.panelThickness / 2 - next[length] / 2
  const oldRun = previous[length] - previous.depth - 2 * previous.panelThickness
  const newRun = next[length] - next.depth - 2 * next.panelThickness
  if (!Number.isFinite(oldStart) || !Number.isFinite(oldRun) || oldRun <= 0) return stock.localPosition
  const oldAcross = (previous.depth - previous[otherLength]) / 2
  const newAcross = (next.depth - next[otherLength]) / 2
  const oldPosition = part.localPosition
  return {
    ...stock.localPosition,
    [along]: oldStart === newStart && oldRun === newRun
      ? oldPosition[along]
      : newStart + ((oldPosition[along] - oldStart) / oldRun) * newRun,
    [across]: oldAcross === newAcross ? oldPosition[across] : oldPosition[across] + (newAcross - oldAcross),
  }
}

function regenerateParts(unit: FurnitureUnit, params: Record<string, number>, preserveThickness = false): PartV2[] {
  const generatedByRole = new Map(generateCornerBenchParts(params).map((part) => [part.role, part]))
  // Iterate over the current instance so a deleted stock role stays deleted.
  return unit.parts.map((part): PartV2 => {
    const stock = generatedByRole.get(part.role)
    if (!stock) return part

    if (preserveThickness && part.thicknessAxis !== stock.thicknessAxis) {
      throw new Error('Товщина плити змінюється у властивостях')
    }

    const upholstered = stock.material.id === fabric.id
    const parameter = upholstered
      ? (stock.thicknessAxis === 'y' ? 'cushionThickness' : 'backThickness')
      : 'panelThickness'
    const previousThickness = unit.params[parameter]
    const keepPhysicalThickness = preserveThickness || (upholstered && previousThickness === params[parameter]
      && part.thicknessAxis === stock.thicknessAxis)
    const thickness = dimensionByAxis[stock.thicknessAxis]
    const rebuilt = {
      ...part,
      localPosition: supportPosition(part, stock, unit.params, params),
      dimensions: keepPhysicalThickness
        ? { ...stock.dimensions, [thickness]: part.dimensions[thickness] }
        : stock.dimensions,
      thicknessAxis: stock.thicknessAxis,
    }
    if (preserveThickness) return rebuilt

    // Older projects saved the material alone. Record a detectable override before changing the nominal thickness.
    const override = part.materialThicknessOverride || part.material.id !== stock.material.id
      || part.material.thickness !== previousThickness
    return {
      ...rebuilt,
      ...(override ? { materialThicknessOverride: true } : { material: { ...part.material, thickness: stock.material.thickness } }),
    }
  })
}

function validatePositionedParts(parts: PartV2[], position: Position) {
  const inverse = { x: -position.x, y: -position.y, z: -position.z }
  for (const part of parts) {
    if (!isPartV2(part)) {
      const banding = validateEdgeBandingDimensions(part)
      if (!banding.ok) throw new Error(banding.message)
      throw new Error('Зміна габаритів залишає некоректні розміри деталі')
    }
    const localBounds = getFinishedPartBounds(part)
    const positioned = translateBounds(localBounds, position)
    const size = axisSizes(calculateFinishedSize(part))
    if (!hasRepresentableSpans(positioned, size)
      || !matchesFaces(translateBounds(positioned, inverse), localBounds, size, position)) {
      throw new Error(invalidBounds)
    }
  }
}

export function resizeCornerBench(unit: FurnitureUnit, params: Record<string, number>): Pick<FurnitureUnit, 'parts' | 'params'> {
  const parts = regenerateParts(unit, params)
  validatePositionedParts(parts, unit.position)
  return { parts, params: { ...params } }
}

interface EnvelopeResize {
  axis: Axis
  parameter: string
  stationarySide: 'min' | 'max'
  anchor: number
  spanChange: number
  targetSpan: number
}

function envelopeLimits(base: PartV2[], sample: PartV2[], axis: Axis, sampleStep: number, span: number) {
  const minByRate = new Map<number, number>()
  const maxByRate = new Map<number, number>()
  for (const [index, part] of base.entries()) {
    const bounds = getFinishedPartBounds(part)
    const measured = getFinishedPartBounds(sample[index])
    // A stock face moves by zero, a half, or a full millimeter per millimeter of the native size.
    const rate = (side: 'min' | 'max') => Math.round(2 * ((measured[side][axis] - bounds[side][axis]) / sampleStep)) / 2
    const lowRate = rate('min')
    const highRate = rate('max')
    minByRate.set(lowRate, Math.min(minByRate.get(lowRate) ?? Infinity, bounds.min[axis]))
    maxByRate.set(highRate, Math.max(maxByRate.get(highRate) ?? -Infinity, bounds.max[axis]))
  }

  // The finished span is the largest separation between a minimum face and a maximum face.
  // Each pair bounds the native size change. An endpoint of their common interval reaches the requested span.
  let minChange = -Infinity
  let maxChange = Infinity
  for (const [lowRate, low] of minByRate) {
    for (const [highRate, high] of maxByRate) {
      const rate = highRate - lowRate
      const remaining = span - (high - low)
      if (rate > 0) maxChange = Math.min(maxChange, remaining / rate)
      else if (rate < 0) minChange = Math.max(minChange, remaining / rate)
      else if (remaining < -roundoffLimit(span, span, Math.abs(low), Math.abs(high))) {
        throw new Error(invalidEnvelope)
      }
    }
  }
  if (minChange > maxChange) throw new Error(invalidEnvelope)
  return [minChange, maxChange].filter(Number.isFinite)
}

export function resizeCornerBenchEnvelope(unit: FurnitureUnit, {
  axis, parameter, stationarySide, anchor, spanChange, targetSpan,
}: EnvelopeResize): FurnitureUnit {
  const nominal = unit.params[parameter]
  const build = (size: number) => {
    const params = { ...unit.params, [parameter]: size }
    const parts = regenerateParts(unit, params, true)
    const bounds = getFinishedUnitBounds(parts)!
    return { params, parts, bounds }
  }
  const fits = (bounds: PartBounds) => {
    const span = bounds.max[axis] - bounds.min[axis]
    return Math.abs(span - targetSpan) <= roundoffLimit(targetSpan, targetSpan, boundsScale(bounds, axis))
  }
  const tryBuild = (size: number) => {
    try {
      return build(size)
    } catch {
      return undefined
    }
  }
  let fitted = tryBuild(nominal + spanChange)
  if (!fitted || !fits(fitted.bounds)) {
    const base = build(nominal)
    const sample = tryBuild(nominal + nominal / 4) ?? tryBuild(nominal - nominal / 4) ?? fitted
    if (!sample || sample.params[parameter] === nominal) throw new Error(invalidEnvelope)
    const changes = envelopeLimits(base.parts, sample.parts, axis, sample.params[parameter] - nominal, targetSpan)
      .sort((first, second) => Math.abs(first - spanChange) - Math.abs(second - spanChange))
    fitted = undefined
    for (const change of changes) {
      const candidate = tryBuild(nominal + change)
      if (!candidate || !fits(candidate.bounds)) continue
      fitted = candidate
      break
    }
    if (!fitted) throw new Error(invalidEnvelope)
  }

  // Translate the assembly as one object so fitting its outer faces preserves every stock joint.
  const position = { ...unit.position, [axis]: unit.position[axis] + (anchor - fitted.bounds[stationarySide][axis]) }
  const anchored = unit.position[axis] + anchor
  const world = translateBounds(fitted.bounds, position)
  const expectedMin = stationarySide === 'min' ? anchored : anchored - targetSpan
  const expectedMax = stationarySide === 'max' ? anchored : anchored + targetSpan
  const tolerance = roundoffLimit(targetSpan, targetSpan, Math.abs(anchored), boundsScale(world, axis))
  if (!hasFiniteOrderedBounds(world) || Math.abs(world.min[axis] - expectedMin) > tolerance
    || Math.abs(world.max[axis] - expectedMax) > tolerance) {
    throw new Error(invalidBounds)
  }
  validatePositionedParts(fitted.parts, position)
  return { ...unit, params: fitted.params, parts: fitted.parts, position }
}
