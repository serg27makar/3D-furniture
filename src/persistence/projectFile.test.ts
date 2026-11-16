import { describe, expect, it } from 'vitest'
import { createCabinetTemplate } from '../domain/templates/cabinet'
import { parseProject, serializeProject } from './projectFile'

describe('project file', () => {
  it('round-trips a valid project', () => {
    const project = createCabinetTemplate({ width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 })
    expect(parseProject(serializeProject(project))).toEqual({ ok: true, project })
  })

  it.each(['not json', '{"version":2,"parts":[]}', '{"version":1,"name":"x","parts":[{"dimensions":{"width":0}}]}'])('rejects invalid input without a replacement project', (json) => {
    const result = parseProject(json)
    expect(result.ok).toBe(false)
    expect('project' in result).toBe(false)
  })

  it.each([
    '{"version":1,"name":"x","parts":[{"id":"bad","name":"Bad","kind":"panel","dimensions":{},"position":{},"material":{}}]}',
    '{"version":1,"name":"x","parts":[{"id":"bad","name":"Bad","kind":"panel","dimensions":{"width":10,"height":10,"depth":10},"position":{"x":0,"y":0,"z":0}}]}',
    '{"version":1,"name":"x","parts":[{"id":"same","name":"A","kind":"panel","dimensions":{"width":10,"height":10,"depth":10},"position":{"x":0,"y":0,"z":0},"material":{"id":"m","name":"M","color":"#fff","thickness":10}},{"id":"same","name":"B","kind":"panel","dimensions":{"width":10,"height":10,"depth":10},"position":{"x":0,"y":0,"z":0},"material":{"id":"m","name":"M","color":"#fff","thickness":10}}]}'
  ])('rejects structurally incomplete or duplicate parts', (json) => {
    expect(parseProject(json).ok).toBe(false)
  })
})
