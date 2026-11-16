import { describe, expect, it } from 'vitest'
import { addPart, removePart, updatePart } from './commands'
import { createBoard, createEmptyProject } from './factories'

describe('editor commands', () => {
  it('adds and removes a part without mutating the original project', () => {
    const original = createEmptyProject('Лавка')
    const board = createBoard('seat', 'Сидіння')
    const added = addPart(original, board)
    expect(original.parts).toHaveLength(0)
    expect(added.parts).toEqual([board])
    expect(removePart(added, 'seat').parts).toHaveLength(0)
    expect(removePart(added, 'missing')).toBe(added)
  })

  it('updates valid dimensions and rejects zero width', () => {
    const project = addPart(createEmptyProject(), createBoard('board', 'Дошка'))
    expect(updatePart(project, 'board', { dimensions: { width: 1200, height: 40, depth: 300 } }).parts[0].dimensions.width).toBe(1200)
    expect(() => updatePart(project, 'board', { dimensions: { width: 0, height: 40, depth: 300 } })).toThrow()
  })
})
