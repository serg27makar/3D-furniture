import { describe, expect, it } from 'vitest'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import type { FurnitureProjectV2, PartV2 } from './types'

const part: PartV2 = {
  id: 'left',
  role: 'left',
  name: 'Left',
  kind: 'panel',
  localPosition: { x: -391, y: 450, z: 0 },
  dimensions: { width: 18, height: 864, depth: 420 },
  thicknessAxis: 'x',
  material: { id: 'm', name: 'Oak', color: '#b9824f', thickness: 18 },
  edgeBanding: { sides: ['maxV'], thickness: 2, includedInFinishedSize: true },
}

const project: FurnitureProjectV2 = {
  version: 2,
  name: 'Workshop',
  units: [{
    id: 'cabinet',
    name: 'Cabinet',
    templateId: 'cabinet',
    templateVersion: 1,
    position: { x: 1000, y: 0, z: 20 },
    params: { width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 0 },
    parts: [part],
  }],
  looseParts: [{ ...part, id: 'spare-left' }],
}

describe('version 2 project files', () => {
  it('round-trips unit and loose geometry, material and banding', () => {
    expect(parseProjectV2(serializeProject(project))).toEqual({ ok: true, project })
  })

  it.each([
    ['duplicate pooled part IDs', { ...project, looseParts: [part] }],
    ['duplicate unit IDs', { ...project, units: [project.units[0], { ...project.units[0], parts: [] }] }],
    ['an ID shared by a unit and part', { ...project, looseParts: [{ ...part, id: 'cabinet' }] }],
    ['a missing local position', { ...project, looseParts: [{ ...part, localPosition: undefined }] }],
    ['non-positive banding thickness', { ...project, looseParts: [{ ...part, id: 'spare-left', edgeBanding: { ...part.edgeBanding, thickness: 0 } }] }],
    ['non-numeric template parameters', { ...project, units: [{ ...project.units[0], params: { width: '800' } }] }],
  ])('rejects %s', (_, invalid) => {
    const result = parseProjectV2(JSON.stringify(invalid))
    expect(result.ok).toBe(false)
    expect(result).not.toHaveProperty('project')
  })
})
