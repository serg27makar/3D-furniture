import { describe, expect, it } from 'vitest'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import { isLegacyProject, isProjectV2 } from './migrateProject'
import { createCabinetTemplate } from './templates/cabinet'
import type { FurnitureProjectV2, Part } from './types'
import { addUnit } from './units'

const params = { width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 }

const board: Part = {
  id: 'spare',
  name: 'Saved offcut',
  kind: 'board',
  position: { x: 1100, y: 10, z: -45 },
  dimensions: { width: 250, height: 20, depth: 100 },
  material: { id: 'custom', name: 'Custom finish', color: '#654321', thickness: 18 },
}

function savedAsLocalPart(part: Part) {
  const { position, ...saved } = part
  return { ...saved, localPosition: position }
}

describe('version 1 project migration', () => {
  it('accepts old V2 units without facade modules and validates optional module data', () => {
    const empty: FurnitureProjectV2 = { version: 2, name: 'Test', units: [], looseParts: [] }
    const project = addUnit(empty, 'cabinet')
    expect(isProjectV2(project)).toBe(true)

    const valid = structuredClone(project)
    valid.units[0].facadeModules = [{
      id: 'drawer-one', kind: 'drawer-stack', opening: { id: 'opening-1', minY: 36, maxY: 400 }, count: 2,
    }]
    expect(isProjectV2(valid)).toBe(true)

    const invalid = structuredClone(valid)
    invalid.units[0].facadeModules![0].count = 0
    expect(isProjectV2(invalid)).toBe(false)
  })

  it('infers nominal parameters and preserves saved world geometry of a complete translated cabinet', () => {
    const cabinet = createCabinetTemplate(params)
    const project = {
      ...cabinet,
      name: 'Saved cabinet',
      parts: cabinet.parts.map((part) => ({
        ...part,
        name: part.kind === 'shelf' ? 'Adjusted shelf' : part.name,
        material: part.kind === 'shelf' ? board.material : part.material,
        position: { x: part.position.x + 100, y: part.position.y + 55 + (part.kind === 'shelf' ? 60 : 0), z: part.position.z - 25 },
      })).concat(board),
    }
    const result = parseProjectV2(serializeProject(project))
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.project).toMatchObject({
      version: 2,
      name: 'Saved cabinet',
      units: [{
        templateId: 'cabinet',
        templateVersion: 1,
        position: { x: 100, y: 55, z: -25 },
        params,
      }],
      looseParts: [savedAsLocalPart(board)],
    })
    expect(result.project.units).toHaveLength(1)
    const [unit] = result.project.units
    expect(unit.parts.map((part) => ({
      id: part.id,
      name: part.name,
      kind: part.kind,
      material: part.material,
      dimensions: part.dimensions,
      position: {
        x: unit.position.x + part.localPosition.x,
        y: unit.position.y + part.localPosition.y,
        z: unit.position.z + part.localPosition.z,
      },
    }))).toEqual(project.parts.slice(0, -1))
    expect(unit.parts.find((part) => part.id === 'cabinet-shelf-1')).toMatchObject({
      role: 'shelf-1',
      thicknessAxis: 'y',
      edgeBanding: { sides: [] },
    })
  })

  it('preserves a legacy shelf whose saved world position cannot be represented relative to the cabinet', () => {
    const cabinet = createCabinetTemplate(params)
    const project = {
      ...cabinet,
      parts: cabinet.parts.map((part) => ({
        ...part,
        position: { ...part.position, x: part.kind === 'shelf' ? 1 : 1e16 + part.position.x },
      })),
    }
    const result = parseProjectV2(serializeProject(project))
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const projectedPositions = new Map(result.project.looseParts.map((part) => [part.id, part.localPosition]))
    for (const unit of result.project.units) {
      for (const part of unit.parts) {
        projectedPositions.set(part.id, {
          x: unit.position.x + part.localPosition.x,
          y: unit.position.y + part.localPosition.y,
          z: unit.position.z + part.localPosition.z,
        })
      }
    }
    expect(projectedPositions).toEqual(new Map(project.parts.map((part) => [part.id, part.position])))
  })

  it('rejects sparse legacy parts before attempting migration', () => {
    expect(isLegacyProject({ version: 1, name: 'Sparse cabinet', parts: new Array(1) })).toBe(false)
  })

  it.each(['incomplete', 'inconsistent'])('preserves an %s cabinet as loose parts', (scenario) => {
    const cabinet = createCabinetTemplate(params)
    const parts = scenario === 'incomplete'
      ? cabinet.parts.filter((part) => part.id !== 'cabinet-plinth')
      : cabinet.parts.map((part) => part.id === 'cabinet-right' ? { ...part, position: { ...part.position, x: 1000 } } : part)
    const project = { ...cabinet, parts: [...parts, board] }
    const result = parseProjectV2(serializeProject(project))
    expect(result).toMatchObject({
      ok: true,
      project: { version: 2, name: project.name, units: [], looseParts: project.parts.map(savedAsLocalPart) },
    })
  })

  it('preserves both parts when damaged legacy IDs collide', () => {
    const project = { version: 1, name: 'Repeated IDs', parts: [board, { ...board, name: 'Second offcut' }, { ...board, id: 'spare-2' }] }
    const result = parseProjectV2(JSON.stringify(project))
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const { looseParts } = result.project
    expect(looseParts.map((part) => part.id)).toEqual(['spare', 'spare-3', 'spare-2'])
    expect(looseParts).toMatchObject([
      savedAsLocalPart(board),
      { ...savedAsLocalPart(board), id: 'spare-3', name: 'Second offcut' },
      { ...savedAsLocalPart(board), id: 'spare-2' },
    ])
  })

  it('refuses a damaged file with unreadable geometry without returning a partial project', () => {
    const json = JSON.stringify({
      version: 1,
      name: 'Damaged',
      parts: [board, { ...board, id: 'broken', dimensions: { width: null, height: 20, depth: 100 } }],
    })
    const result = parseProjectV2(json)
    expect(result.ok).toBe(false)
    expect(result).not.toHaveProperty('project')
  })
})
