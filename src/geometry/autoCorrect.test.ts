import { describe, expect, it, vi } from 'vitest'
import * as transforms from '../domain/transforms'
import type { Axis, Position } from '../domain/types'
import { addUnit } from '../domain/units'
import { at, board, box, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import { findSafeCorrection } from './autoCorrect'
import { analyzePlacement } from './relations'

const directions = ['x', 'y', 'z'] as const
type Box = ReturnType<typeof box>
type BoxRelation = 'gap' | 'overlap' | 'touch' | `${Axis}-${'min' | 'max'}`

function centeredBox(x: number, y: number, z: number, width: number, height: number, depth: number): Box {
  return box([x - width / 2, x + width / 2], [y - height / 2, y + height / 2], [z - depth / 2, z + depth / 2])
}

function oracleRelation(source: Box, target: Box, active: Axis = 'x', shift = 0): BoxRelation {
  let contact: BoxRelation | undefined
  for (const axis of directions) {
    const movement = axis === active ? shift : 0
    const left = source.min[axis] + movement
    const right = source.max[axis] + movement
    if (right < target.min[axis] || left > target.max[axis]) return 'gap'
    if (right === target.min[axis] || left === target.max[axis]) {
      contact = contact ? 'touch' : `${axis}-${right === target.min[axis] ? 'max' : 'min'}`
    }
  }
  return contact ?? 'overlap'
}

// Integer fixtures put every face endpoint on the grid, so brute force can check the global minimum independently.
function oracleTranslation(sources: Box[], targets: Box[]) {
  const pairs = sources.flatMap((source) => targets.map((target) => ({ source, target })))
  for (let distance = 1; distance <= 500; distance++) {
    for (const axis of directions) for (const delta of [-distance, distance]) {
      let face = false
      let safe = true
      for (const { source, target } of pairs) {
        const after = oracleRelation(source, target, axis, delta)
        if (after === 'overlap') {
          safe = false
          break
        }
        if (after === `${axis}-min` || after === `${axis}-max`) face = true
      }
      if (safe && face) return { ...at(0, 0, 0), [axis]: delta }
    }
  }
}

function boxBoard(id: string, { min, max }: Box, offset: Position = at(0, 0, 0)) {
  return board(id, at((min.x + max.x) / 2 - offset.x, (min.y + max.y) / 2 - offset.y, (min.z + max.z) / 2 - offset.z),
    max.x - min.x, max.y - min.y, max.z - min.z)
}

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

  it.each([{ obstacleX: 465, width: 870 }, { obstacleX: 115, width: 170 }])(
    'finds the nearest safe face past the blocked first exit (obstacle X $obstacleX)', ({ obstacleX, width }) => {
      const moving = board('moving', at(0, 0, 0), 100, 1200, 1200)
      const obstacle = board('obstacle', at(obstacleX, 0, 0), width, 1200, 1200)
      const blocker = board('blocker', at(-105, 0, 0), 100, 1200, 1200)
      const selection = pickPart('moving')
      for (const targets of [[obstacle, blocker], [blocker, obstacle]]) {
        const result = findSafeCorrection(selection, project([moving, ...targets]))

        expect(result).toMatchObject({ kind: 'safe', position: at(-205, 0, 0) })
        if (result.kind !== 'safe') continue
        expect(analyzePlacement(result.project, selection)).toMatchObject([
          { target: { selection: pickPart('blocker') }, relation: { kind: 'contact', contact: { axis: 'x' } } },
        ])
      }
    },
  )

  it('matches an integer-grid oracle for blocked exits, simultaneous overlaps and incidental contacts', () => {
    const moving = centeredBox(0, 0, 0, 100, 120, 140)
    const ownerPosition = at(173, -47, 89)
    const cases: { sources: Box[]; targets: Box[] }[] = []
    for (const width of [100, 170, 870]) for (const blockerX of [-190, -105, -80]) for (const blockerY of [-70, 0, 70]) {
      cases.push({
        sources: [centeredBox(0, 0, 0, 100, 1200, 1200)],
        targets: [centeredBox(30 + width / 2, 0, 0, width, 1200, 1200), centeredBox(blockerX, blockerY, 0, 100, 1200, 1200)],
      })
    }
    let seed = 1066491
    const random = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor(seed / 2 ** 32 * limit)
    }
    for (let index = 0; index < 96; index++) {
      cases.push({
        sources: index % 3 === 2 ? [moving, centeredBox(-50, 90, 35, 180, 60, 130)] : [moving],
        targets: [
          centeredBox(30, 0, 0, 60 + 2 * random(100), 60 + 2 * random(200), 60 + 2 * random(200)),
          centeredBox(-30, 0, 0, 60 + 2 * random(100), 60 + 2 * random(200), 60 + 2 * random(200)),
          centeredBox(random(370) - 185, random(370) - 185, random(370) - 185, 120, 100, 80),
          centeredBox([0, -110, 110][index % 3], -110, index % 4 === 0 ? 110 : 0, 120, 100, 80),
        ],
      })
    }

    for (const [index, { sources, targets }] of cases.entries()) {
      const selection = sources.length > 1 ? pickUnit('owner') : index % 2 === 0 ? pickPart('moving-0', 'owner') : pickPart('moving-0')
      const selected = sources.map((source, i) => boxBoard(`moving-${i}`, source, selection.unitId ? ownerPosition : undefined))
      const obstacles = targets.map((target, i) => boxBoard(`obstacle-${i}`, target))
      const scene = selection.unitId ? project(obstacles, [unit('owner', ownerPosition, selected)]) : project([...selected, ...obstacles])
      const expected = oracleTranslation(sources, targets)
      const actual = findSafeCorrection(selection, scene)

      expect(actual.kind === 'safe' ? actual.delta : undefined, `oracle case ${index}`).toEqual(expected)
    }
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

  it('takes the shortest safe exit when it lifts away from an incidental support', () => {
    const scene = project([
      board('moving', at(0, 100, 0), 300, 100, 300),
      board('support', at(0, 0, 0), 1000, 100, 1000),
      board('obstacle', at(0, 70, 120), 200, 100, 100),
    ])

    expect(findSafeCorrection(pickPart('moving'), scene)).toMatchObject({ kind: 'safe', position: at(0, 170, 0) })
  })

  it.each([
    { contact: 'face', x: 0, z: 0 },
    { contact: 'edge', x: -100, z: 0 },
    { contact: 'corner', x: -100, z: -100 },
  ])('clears interference when the only safe direction breaks incidental $contact contact', ({ x, z }) => {
    const moving = board('moving', at(0, 0, 0), 100, 100, 100)
    const target = board('target', at(50, 0, 0), 100, 1200, 1200)
    const support = board('incidental', at(x, -100, z), 100, 100, 100)
    const stop = board('stop', at(-501, 0, 0), 900, 1200, 1200)
    const selection = pickPart(moving.id)

    const result = findSafeCorrection(selection, project([moving, target, support, stop]))

    expect(result).toMatchObject({ kind: 'safe', delta: at(150, 0, 0) })
    if (result.kind !== 'safe') return
    expect(analyzePlacement(result.project, selection)).toMatchObject([
      { target: { selection: pickPart(target.id) }, relation: { kind: 'contact', contact: { kind: 'face', axis: 'x' } } },
    ])
  })

  it('retains the exact shared face coordinate between adjacent forbidden intervals', () => {
    const moving = board('moving', at(0, 0, 0), 100, 100, 100)
    const left = board('left', at(-212.375, 0, 0), 525, 1200, 1200)
    const right = board('right', at(250.125, 0, 0), 200, 1200, 1200)
    const selection = pickPart(moving.id)

    const result = findSafeCorrection(selection, project([moving, left, right]))

    expect(result).toMatchObject({ kind: 'safe', delta: at(100.125, 0, 0) })
    if (result.kind !== 'safe') return
    expect(analyzePlacement(result.project, selection).map(({ relation }) => relation.kind)).toEqual(['contact', 'contact'])
  })

  it('rejects a dense no-solution search before trying any full-project move', () => {
    const moving = board('moving', at(0, 0, 0), 100, 100, 100)
    // Two overlapping intervals jointly block the entire 500 mm range on X. Both individually block Y and Z.
    const left = board('left', at(-400, 0, 0), 800, 1200, 1200)
    const right = board('right', at(475, 0, 0), 1000, 1200, 1200)
    const decoys = Array.from({ length: 250 }, (_, index) =>
      board(`decoy-${index}`, at(index + 1, (index + 1) / 3, (index + 1) / 5), 100, 100, 100))
    const movePart = vi.spyOn(transforms, 'movePart')
    try {
      expect(findSafeCorrection(pickPart(moving.id), project([moving, left, right, ...decoys])))
        .toEqual({ kind: 'unavailable', reason: 'no-safe-position' })
      expect(movePart).toHaveBeenCalledTimes(0)
    } finally {
      movePart.mockRestore()
    }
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
