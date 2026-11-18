import { describe, expect, it } from 'vitest'
import { at, board, box, unit } from '../test/placementFixtures'
import { hasBroadPhaseOverlap, partAabb, translateAabb, unitAabb } from './aabb'

describe('finished world bounds', () => {
  it.each([
    { included: false, bounds: box([109, 133], [194, 198], [-17, -5]) },
    { included: true, bounds: box([109, 129], [194, 198], [-13, -5]) },
  ])('accounts for banding with includedInFinishedSize = $included', ({ included, bounds }) => {
    const panel = board('banded', at(19, -4, 21), 20, 4, 8)
    panel.edgeBanding = { sides: ['maxU', 'minV'], thickness: 4, includedInFinishedSize: included }
    expect(partAabb(panel, at(100, 200, -30))).toMatchObject(bounds)
  })

  it('bounds the union of all actual parts rather than template dimensions', () => {
    const cabinet = unit('u', at(100, 50, -10), [
      board('p1', at(-20, 0, 4), 10, 20, 4),
      board('p2', at(35, 0, -4), 30, 10, 4),
    ])
    expect(unitAabb(cabinet)).toMatchObject(box([75, 150], [40, 60], [-16, -4]))
    expect(unitAabb({ ...cabinet, parts: [] })).toBeUndefined()
  })
})

describe('unit broad phase', () => {
  it.each([
    { title: 'includes contact on the boundary', x: 20, padding: 0, expected: true },
    { title: 'rejects separated boxes', x: 21, padding: 0, expected: false },
    { title: 'retains pairs within requested clearance', x: 35, padding: 15, expected: true },
    { title: 'rejects pairs beyond requested clearance', x: 35.01, padding: 15, expected: false },
  ])('$title', ({ x, padding, expected }) => {
    expect(hasBroadPhaseOverlap(box([0, 20], [0, 10], [0, 10]), box([x, x + 10], [0, 10], [0, 10]), padding))
      .toBe(expected)
  })

  it('retains a translated decimal pair at the padding boundary', () => {
    expect(hasBroadPhaseOverlap(box([980.6, 1000.3 + 0.3], [0, 10], [0, 10]),
      box([1015.6, 1025.6], [0, 10], [0, 10]), 15)).toBe(true)
  })

  it('rejects non-finite box coordinates and translations', () => {
    const finite = box([0, 20], [0, 10], [0, 10])
    expect(() => hasBroadPhaseOverlap(finite, box([NaN, 20], [0, 10], [0, 10]))).toThrow(RangeError)
    expect(() => translateAabb(finite, at(Infinity, 0, 0))).toThrow(RangeError)
    expect(() => partAabb(board('p', at(0, 0, 0), Infinity, 10, 10))).toThrow(RangeError)
  })
})
