import { describe, expect, it } from 'vitest'
import { addUnit } from '../domain/units'
import { at, board, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import { findSafeCorrection } from './autoCorrect'
import { analyzePlacement } from './relations'

describe('findSafeCorrection', () => {
  it.each([
    { movingX: 80, targetX: 153, expectedX: 53, deltaX: -27 },
    { movingX: -80, targetX: -153, expectedX: -53, deltaX: 27 },
    { movingX: 0, targetX: 0, expectedX: -100, deltaX: -100 },
  ])('chooses the nearest exact face, including ties and either sign ($movingX, $targetX)', ({ movingX, targetX, expectedX, deltaX }) => {
    const moving = board('moving', at(movingX, 0, 0), 100, 100, 100)
    const target = board('target', at(targetX, 0, 0), 100, 100, 100)
    const scene = project([moving, target])
    const selection = pickPart('moving')

    const result = findSafeCorrection(selection, scene)

    expect(result).toMatchObject({ kind: 'safe', position: at(expectedX, 0, 0), delta: at(deltaX, 0, 0) })
    if (result.kind !== 'safe') return
    expect(analyzePlacement(result.project, selection)).toMatchObject([{ relation: { kind: 'contact', contact: { axis: 'x' } } }])
    expect(result.project.looseParts[1]).toBe(target)
    expect(scene.looseParts[0].localPosition.x).toBe(movingX)
  })

  it('uses an exit that clears both overlaps, regardless of object order', () => {
    const moving = board('moving', at(0, 0, 0), 100, 300, 300)
    const stopA = board('stop A', at(70, -80, 0), 100, 140, 200)
    const stopB = board('stop B', at(80, 80, 0), 100, 140, 200)

    for (const targets of [[stopA, stopB], [stopB, stopA]]) {
      const selection = pickPart('moving')
      const result = findSafeCorrection(selection, project([moving, ...targets]))
      expect(result).toMatchObject({ kind: 'safe', position: at(-30, 0, 0) })
      if (result.kind !== 'safe') continue
      expect(analyzePlacement(result.project, selection)).toMatchObject([{ target: { selection: pickPart('stop A') }, relation: { kind: 'contact' } }])
    }
  })

  it('declines a partial fix when either short X exit leaves the other overlap', () => {
    const scene = project([
      board('moving', at(0, 0, 0), 1000, 1200, 1200),
      board('left', at(-800, 0, 0), 1000, 1200, 1200),
      board('right', at(800, 0, 0), 1000, 1200, 1200),
    ])

    expect(findSafeCorrection(pickPart('moving'), scene)).toEqual({ kind: 'unavailable', reason: 'no-safe-position' })
  })

  it('skips a nearer exit that would interfere with a previously clear part', () => {
    const scene = project([
      board('moving', at(0, 0, 0), 100, 200, 200),
      board('target', at(80, 0, 0), 100, 200, 200),
      board('blocker', at(-105, 0, 0), 100, 200, 200),
    ])

    expect(findSafeCorrection(pickPart('moving'), scene)).toMatchObject({ kind: 'safe', position: at(180, 0, 0) })
  })

  it.each([
    { target: at(0, 80, 0), expected: at(0, -20, 0) },
    { target: at(0, 0, -80), expected: at(0, 0, 20) },
  ])('uses off-axis exits when they are nearer ($target)', ({ target, expected }) => {
    const scene = project([board('moving', at(0, 0, 0), 100, 100, 100), board('target', target, 100, 100, 100)])

    expect(findSafeCorrection(pickPart('moving'), scene)).toMatchObject({ kind: 'safe', position: expected })
  })

  it('places the finished banded face exactly in a translated child command', () => {
    const moving = {
      ...board('moving', at(230, 0, 0), 100, 100, 100),
      edgeBanding: { includedInFinishedSize: false, sides: ['maxU' as const], thickness: 0.15 },
    }
    const scene = project([board('stop', at(104.1875, 0, 0), 100, 100, 100)], [unit('owner', at(-190, 0, 0), [moving])])
    const selection = pickPart('moving', 'owner')
    const result = findSafeCorrection(selection, scene)

    expect(result).toMatchObject({ kind: 'safe' })
    if (result.kind !== 'safe') return
    expect(result.position.x).toBeCloseTo(194.0375, 12)
    expect(analyzePlacement(result.project, selection)).toMatchObject([{ relation: { kind: 'contact', contact: { axis: 'x' } } }])
  })

  it('slides along an existing support when a shorter exit would lose its face contact', () => {
    const scene = project([
      board('moving', at(0, 100, 0), 300, 100, 300),
      board('support', at(0, 0, 0), 1000, 100, 1000),
      board('obstacle', at(0, 130, 0), 200, 100, 500),
    ])

    expect(findSafeCorrection(pickPart('moving'), scene)).toMatchObject({ kind: 'safe', position: at(-250, 100, 0) })
  })

  it.each([
    { targetX: 500, expected: { kind: 'safe', position: at(-500, 0, 0) } },
    { targetX: 499.99, expected: { kind: 'unavailable', reason: 'no-safe-position' } },
  ])('enforces the inclusive 500 mm cap (target X $targetX)', ({ targetX, expected }) => {
    const moving = board('moving', at(0, 0, 0), 1000, 1200, 1200)
    const target = board('target', at(targetX, 0, 0), 1000, 1200, 1200)

    expect(findSafeCorrection(pickPart('moving'), project([moving, target]))).toMatchObject(expected)
  })

  const child = board('child', at(25, 0, 0), 100, 100, 100)
  const sibling = board('sibling', at(25, 100, 0), 100, 100, 100)
  const owner = unit('owner', at(1000, 200, -800), [child, sibling])
  const stop = board('stop', at(1100, 200, -800), 100, 80, 100)

  it('moves a selected unit in world coordinates and keeps its local construction intact', () => {
    const result = findSafeCorrection(pickUnit('owner'), project([stop], [owner]))

    expect(result).toMatchObject({ kind: 'safe', position: at(975, 200, -800), delta: at(-25, 0, 0) })
    if (result.kind !== 'safe') return
    expect(result.project.units[0].parts).toBe(owner.parts)
    expect(result.project.looseParts[0]).toBe(stop)
  })

  it('moves only a selected child in unit-local coordinates', () => {
    const result = findSafeCorrection(pickPart('child', 'owner'), project([stop], [owner]))

    expect(result).toMatchObject({ kind: 'safe', position: at(0, 0, 0), delta: at(-25, 0, 0) })
    if (result.kind !== 'safe') return
    expect(result.project.units[0].position).toBe(owner.position)
    expect(result.project.units[0].parts[1]).toBe(sibling)
    expect(result.project.looseParts[0]).toBe(stop)
  })

  it('allows the corrected loose board to remain inside an empty cabinet compartment', () => {
    const moving = board('moving', at(0, 200, 0), 100, 40, 100)
    const stop = board('stop', at(83, 200, 0), 100, 40, 100)
    const scene = addUnit(project([moving, stop]), 'cabinet')

    expect(findSafeCorrection(pickPart('moving'), scene)).toMatchObject({ kind: 'safe', position: at(-17, 200, 0) })
    expect(findSafeCorrection(pickPart('moving'), { ...scene, looseParts: [moving] }))
      .toEqual({ kind: 'unavailable', reason: 'no-interference' })
  })

  it('reports no interference for a stale selection', () => {
    expect(findSafeCorrection(pickPart('removed'), project())).toEqual({ kind: 'unavailable', reason: 'no-interference' })
  })

  it('reports that unrepresentable finished geometry cannot be corrected', () => {
    const oversized = board('oversized', at(Number.MAX_VALUE, 0, 0), Number.MAX_VALUE, 100, 100)

    expect(findSafeCorrection(pickPart('oversized'), project([oversized])))
      .toEqual({ kind: 'unavailable', reason: 'invalid-geometry' })
  })
})
