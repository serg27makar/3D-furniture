import { describe, expect, it } from 'vitest'
import { partAabb } from '../geometry/aabb'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import { at, bandingOverflowFixtures, board, project } from '../test/placementFixtures'
import { calculateBandLength, calculateFinishedSize, calculateRawCutSize } from './edgeBanding'
import { isPartV2 } from './migrateProject'
import type { Axis, Dimensions, EdgeBandingSide, PartV2 } from './types'

const combinations: Array<{
  sides: EdgeBandingSide[]
  raw: [u: number, v: number, length: number]
  finished: [u: number, v: number, length: number]
}> = [
  { sides: [], raw: [120, 80, 0], finished: [120, 80, 0] },
  { sides: ['minU'], raw: [118, 80, 80], finished: [122, 80, 80] },
  { sides: ['maxU'], raw: [118, 80, 80], finished: [122, 80, 80] },
  { sides: ['minV'], raw: [120, 78, 120], finished: [120, 82, 120] },
  { sides: ['maxV'], raw: [120, 78, 120], finished: [120, 82, 120] },
  { sides: ['minU', 'maxU'], raw: [116, 80, 160], finished: [124, 80, 160] },
  { sides: ['minV', 'maxV'], raw: [120, 76, 240], finished: [120, 84, 240] },
  { sides: ['minU', 'minV'], raw: [118, 78, 198], finished: [122, 82, 202] },
  { sides: ['minU', 'maxV'], raw: [118, 78, 198], finished: [122, 82, 202] },
  { sides: ['maxU', 'minV'], raw: [118, 78, 198], finished: [122, 82, 202] },
  { sides: ['maxU', 'maxV'], raw: [118, 78, 198], finished: [122, 82, 202] },
  { sides: ['minU', 'maxU', 'minV'], raw: [116, 78, 276], finished: [124, 82, 284] },
  { sides: ['minU', 'maxU', 'maxV'], raw: [116, 78, 276], finished: [124, 82, 284] },
  { sides: ['minU', 'minV', 'maxV'], raw: [118, 76, 316], finished: [122, 84, 324] },
  { sides: ['maxU', 'minV', 'maxV'], raw: [118, 76, 316], finished: [122, 84, 324] },
  { sides: ['minU', 'maxU', 'minV', 'maxV'], raw: [116, 76, 392], finished: [124, 84, 408] },
]

const orientations: Record<Axis, (u: number, v: number) => Dimensions> = {
  x: (height, depth) => ({ width: 18, height, depth }),
  y: (width, depth) => ({ width, height: 18, depth }),
  z: (width, height) => ({ width, height, depth: 18 }),
}

function panel(thicknessAxis: Axis, sides: EdgeBandingSide[], includedInFinishedSize: boolean): PartV2 {
  return {
    ...board('panel', at(50, 120, -15), 120, 18, 80),
    dimensions: orientations[thicknessAxis](120, 80),
    thicknessAxis,
    edgeBanding: { sides, includedInFinishedSize, thickness: 2 },
  }
}

describe.each(['x', 'y', 'z'] as const)('panel thickness along %s', (axis) => {
  const size = orientations[axis]

  it.each(combinations)('calculates both sizing modes for $sides', ({ sides, raw, finished }) => {
    const included = panel(axis, sides, true)
    expect(calculateRawCutSize(included)).toEqual(size(raw[0], raw[1]))
    expect(calculateFinishedSize(included)).toEqual(size(120, 80))
    expect(calculateBandLength(included)).toBe(raw[2])

    const added = panel(axis, sides, false)
    expect(calculateRawCutSize(added)).toEqual(size(120, 80))
    expect(calculateFinishedSize(added)).toEqual(size(finished[0], finished[1]))
    expect(calculateBandLength(added)).toBe(finished[2])
  })
})

it.each([
  ['x', at(41, 58, -55), at(59, 180, 27)],
  ['y', at(-12, 111, -55), at(110, 129, 27)],
  ['z', at(-12, 80, -24), at(110, 162, -6)],
] as const)('expands the %s-axis panel on the enabled faces of its AABB', (axis, min, max) => {
  expect(partAabb(panel(axis, ['minU', 'maxV'], false))).toMatchObject({ min, max })
})

it('round-trips banding without rewriting the existing dimensions or side IDs', () => {
  const saved = project([panel('z', ['maxV', 'minU'], false), { ...panel('x', ['maxU'], true), id: 'vertical' }])
  expect(parseProjectV2(serializeProject(saved))).toEqual({ ok: true, project: saved })
})

it.each([60, 61])('rejects a nonpositive raw cut when two bands are %d mm thick', (thickness) => {
  const part = panel('z', ['minU', 'maxU'], true)
  part.edgeBanding.thickness = thickness
  expect(isPartV2(part)).toBe(false)
})

it.each([0, -1, NaN, Infinity])('rejects band thickness %s', (thickness) => {
  const part = panel('y', ['minU'], false)
  part.edgeBanding.thickness = thickness
  expect(isPartV2(part)).toBe(false)
})

it('rejects an overflowing finished size derived from finite inputs', () => {
  const part = panel('y', ['maxU'], false)
  part.dimensions.width = Number.MAX_VALUE
  part.edgeBanding.thickness = Number.MAX_VALUE
  expect(isPartV2(part)).toBe(false)
})

it.each(bandingOverflowFixtures())('rejects file geometry outside world range for a $name', ({ part, owner, invalidThickness }) => {
  const invalidPart = { ...part, edgeBanding: { ...part.edgeBanding, thickness: invalidThickness } }
  expect(Number.isFinite(calculateFinishedSize(invalidPart).width)).toBe(true)
  if (owner) expect(() => partAabb(invalidPart)).not.toThrow()
  expect(() => partAabb(invalidPart, owner?.position)).toThrow(RangeError)

  const invalid = owner ? project([], [{ ...owner, parts: [invalidPart] }]) : project([invalidPart])
  expect(parseProjectV2(serializeProject(invalid)).ok).toBe(false)
})

it('opens and round-trips an existing project with valid geometry and an overflowing band length', () => {
  const part = panel('y', ['minV', 'maxV'], true)
  part.dimensions.width = 1e308
  expect(partAabb(part).max.x).toBe(5e307)
  expect(calculateBandLength(part)).toBe(Infinity)
  const saved = project([part])
  expect(parseProjectV2(serializeProject(saved))).toEqual({ ok: true, project: saved })
})
