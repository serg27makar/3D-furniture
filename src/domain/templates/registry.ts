import type { Axis, FurnitureUnit, PartV2 } from '../types'
import { cabinetName, generateCabinetParts, resizeCabinet, validateCabinetParams } from './cabinet'
import {
  cornerBenchDefaultParams, cornerBenchName, generateCornerBenchParts, resizeCornerBench, validateCornerBenchParams,
} from './cornerBench'

export interface TemplateDefinition {
  readonly id: string
  readonly name: string
  readonly version: number
  readonly defaultParams: Readonly<Record<string, number>>
  readonly resizeParams: Readonly<Record<Axis, string>>
  readonly validate: (params: Readonly<Record<string, number>>) => void
  readonly generate: (params: Readonly<Record<string, number>>) => Omit<PartV2, 'id'>[]
  readonly resize: (unit: FurnitureUnit, params: Record<string, number>) => Pick<FurnitureUnit, 'parts' | 'params'>
}

export const builtInTemplates: readonly TemplateDefinition[] = Object.freeze([
  Object.freeze({
    id: 'cabinet',
    name: cabinetName,
    version: 1,
    defaultParams: Object.freeze({ width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 }),
    resizeParams: Object.freeze({ x: 'width', y: 'height', z: 'depth' }),
    validate: validateCabinetParams,
    generate: generateCabinetParts,
    resize: resizeCabinet,
  }),
  Object.freeze({
    id: 'corner-bench',
    name: cornerBenchName,
    version: 1,
    defaultParams: cornerBenchDefaultParams,
    resizeParams: Object.freeze({ x: 'rightLength', y: 'totalHeight', z: 'leftLength' }),
    validate: validateCornerBenchParams,
    generate: generateCornerBenchParts,
    resize: resizeCornerBench,
  }),
])

export function getTemplate(id: string, version?: number): TemplateDefinition | undefined {
  return builtInTemplates.find((template) => template.id === id && (version === undefined || template.version === version))
}
