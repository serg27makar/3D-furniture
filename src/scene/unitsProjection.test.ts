import { Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createBoard } from '../editor/factories'
import { getUnitBounds, toScenePosition } from './units'

const { position: localPosition, ...board } = createBoard('test-board', 'Дошка')
const part = { ...board, localPosition: { ...localPosition, x: 250, y: 125, z: -125 } }

describe('unit scene projection', () => {
  it('projects identical local part positions relative to separate unit origins', () => {
    const parentPositions = [{ x: 1000, y: -250, z: 500 }, { x: -500, y: 1000, z: -1000 }]
    const worldPositions = parentPositions.map((position) => {
      const unit = new Group()
      unit.position.set(...toScenePosition(position))
      const child = new Group()
      child.position.set(...toScenePosition(part.localPosition))
      unit.add(child)
      return child.getWorldPosition(new Vector3()).toArray()
    })

    expect(worldPositions).toEqual([[1.25, -0.125, 0.375], [-0.25, 1.125, -1.125]])
    expect(toScenePosition(part.localPosition)).toEqual([0.25, 0.125, -0.125])
  })

  it('encloses edited parts using their local centers and dimensions', () => {
    const bounds = getUnitBounds([
      { ...part, dimensions: { width: 500, height: 250, depth: 250 } },
      { ...part, localPosition: { x: -125, y: 750, z: 375 }, dimensions: { width: 250, height: 500, depth: 250 } },
    ])

    expect(bounds).toEqual({ center: [0.125, 0.5, 0.125], size: [0.75, 1, 0.75] })
    expect(getUnitBounds([])).toBeUndefined()
  })
})
