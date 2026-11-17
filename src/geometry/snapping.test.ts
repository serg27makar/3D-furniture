import { describe, expect, it } from 'vitest'
import { addUnit } from '../domain/units'
import { movePart, resizePartFace, resizeUnitFace } from '../domain/transforms'
import { at, board, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import { analyzePlacement } from './relations'
import { findCompatibleFaces, snapGridDelta, snapTransform } from './snapping'

const moving = board('moving', at(10, 25, 50), 20, 50, 100)
const selection = pickPart('moving')
const move = (x: number) => ({ type: 'move' as const, axes: ['x'] as const, delta: at(x, 0, 0) })
const obstacle = (id: string, minX: number, y = 25, z = 50) => board(id, at(minX + 5, y, z), 10, 50, 100)

describe('grid snapping the pointer delta', () => {
  it.each([{ raw: 4.99, snapped: 0 }, { raw: 5 - 1e-10, snapped: 10 }, { raw: 5, snapped: 10 }, { raw: -15, snapped: -20 }])(
    'snaps $raw mm symmetrically, only on active axes', ({ raw, snapped }) => {
      const result = snapTransform(project([moving]), selection, { ...move(raw), delta: at(raw, 49, 9) })
      expect(result).toEqual({ transform: move(snapped) })
    },
  )

  it.each([NaN, Infinity, -Infinity])('rejects non-finite active pointer deltas (%s)', (value) => {
    const scene = project([moving, obstacle('target', 33)])
    const badMove = { ...move(13), axes: ['x', 'y'] as const, delta: at(13, value, 0) }
    const badResize = { type: 'resize' as const, face: { axis: 'x' as const, side: 'max' as const }, delta: value }
    expect(snapTransform(scene, selection, badMove)).toEqual({ reason: 'invalid-input' })
    expect(snapTransform(scene, selection, badResize)).toEqual({ reason: 'invalid-input' })
    expect(findCompatibleFaces(scene, selection, badMove)).toEqual([])
    expect(findCompatibleFaces(scene, selection, badResize)).toEqual([])
    expect(() => snapGridDelta(value)).toThrow(RangeError)
  })
})

describe('face snapping', () => {
  it.each([
    { title: 'uses the raw drag at the exact 15 mm boundary', minX: 48, y: 25, raw: 13, snapped: 28, snap: 'contact' },
    { title: 'does not use the rounded drag to expand capture', minX: 48, y: 25, raw: 12.999, snapped: 10 },
    { title: 'requires positive projected overlap on both axes', minX: 33, y: 75, raw: 13, snapped: 10 },
    { title: 'lets a shallow penetration snap back to a valid contact', minX: 31, y: 25, raw: 13, snapped: 11, snap: 'contact' },
  ])('$title', ({ minX, y, raw, snapped, snap }) => {
    const result = snapTransform(project([moving, obstacle('other', minX, y)]), selection, move(raw))
    expect(result.transform).toEqual(move(snapped))
    expect(result.snap?.kind).toBe(snap)
  })

  it('keeps exact capture after decimal translation at the broad-phase boundary', () => {
    const scene = project([{ ...moving, localPosition: at(990.3, 25, 50) }, obstacle('other', 1015.6)])
    const result = snapTransform(scene, selection, move(0.3))
    expect(result.snap?.kind).toBe('contact')
    expect(result.transform?.delta.x).toBeCloseTo(15.3, 9)
  })

  it.each([
    { raw: -1000, delta: -985, kind: 'contact' },
    { raw: -1000.0001, delta: -1000, kind: undefined },
  ])('handles the capture boundary when a large drag cancels the start coordinate ($raw)', ({ raw, delta, kind }) => {
    const scene = project([{ ...moving, localPosition: at(990.3, 25, 50) }, obstacle('target', 15.3)])
    const result = snapTransform(scene, selection, move(raw))
    expect(result.transform).toEqual(move(delta))
    expect(result.snap?.kind).toBe(kind)
  })

  it('uses grid fallback when face snapping is turned off or the target is excluded', () => {
    const scene = project([moving, obstacle('other', 33)])
    const input = move(11)
    expect(snapTransform(scene, selection, input, { faceSnap: false })).toEqual({ transform: move(10) })
    expect(snapTransform(scene, selection, input, {
      exclude: (entity) => entity.type === 'part' && entity.partId === 'other',
    })).toEqual({ transform: move(10) })
  })

  it('ranks candidates by correction, then contact before alignment, independent of source order', () => {
    const z = obstacle('z', 32)
    const a = obstacle('a', 28)
    const far = obstacle('far', 38)
    const align = board('align', at(22, 25, 50), 20, 50, 100)
    const input = move(10)
    for (const parts of [[moving, z, far, a, align], [align, a, moving, far, z]]) {
      const scene = project(parts)
      const contacts = findCompatibleFaces(scene, selection, input).filter(({ kind }) => kind === 'contact')
      expect(contacts.slice(0, 2).map(({ target, correction }) => [target.selection.partId, correction]))
        .toEqual([['a', -2], ['z', 2]])
      const result = snapTransform(scene, selection, input)
      expect(result).toMatchObject({ transform: move(8), snap: { kind: 'contact', axis: 'x', correction: -2,
        target: { selection: pickPart('a') } } })
    }
  })

  it('aligns nearby same-facing cabinet fronts without reporting opposite-face contact', () => {
    const a = unit('a', at(0, 0, 0), [board('a-front', at(25, 25, 30), 50, 50, 60)])
    const b = unit('b', at(55, 0, 5), [board('b-front', at(25, 25, 30), 50, 50, 60)])
    const input = { type: 'move' as const, axes: ['z'] as const, delta: at(0, 0, 0) }
    expect(snapTransform(project([], [a, b]), pickUnit('a'), input)).toMatchObject({
      transform: { ...input, delta: at(0, 0, 5) },
      snap: { kind: 'alignment', axis: 'z', movingSide: 'min', targetSide: 'min', correction: 5 },
    })
  })

  it('uses the final grid position on perpendicular axes for a plane drag', () => {
    const scene = project([moving, obstacle('z', 33, 86)])
    const input = { type: 'move' as const, axes: ['x', 'y'] as const, delta: at(11, 14, 0) }
    expect(snapTransform(scene, selection, input)).toEqual({ transform: { ...input, delta: at(10, 10, 0) } })
  })

  it('returns a usable transform that gives the same finished contact after the domain command', () => {
    const panel = { ...moving, edgeBanding: { ...moving.edgeBanding, sides: ['maxU' as const], thickness: 2.4 } }
    const scene = project([obstacle('other', 83.4)], [unit('u', at(50, 0, 0), [panel])])
    const selected = pickPart('moving', 'u')
    const result = snapTransform(scene, selected, move(10))
    expect(result.transform?.delta.x).toBeCloseTo(11, 9)
    const committed = movePart(scene, selected, at(10 + result.transform!.delta.x, 25, 50))
    expect(analyzePlacement(committed, selected)).toMatchObject([
      { target: { selection: pickPart('other') }, relation: { kind: 'contact', contact: { kind: 'face' } } },
    ])
  })

  it('commits a translated child contact even when the ideal delta is below local position precision', () => {
    const owner = unit('u', at(-200, 0, 0), [board('child', at(190.3, 25, 50), 20, 50, 100)])
    const scene = project([board('target', at(5.3, 25, 50), 10, 50, 100)], [owner])
    const selected = pickPart('child', 'u')
    const result = snapTransform(scene, selected, move(0))
    expect(result.snap?.kind).toBe('contact')
    const committed = movePart(scene, selected, at(190.3 + result.transform!.delta.x, 25, 50))
    expect(analyzePlacement(committed, selected)).toMatchObject([{ relation: { kind: 'contact' } }])
  })

  it('snaps a resize’s moving face and keeps the opposite face anchored', () => {
    const scene = project([moving, obstacle('other', 43)])
    const face = { axis: 'x' as const, side: 'max' as const }
    const result = snapTransform(scene, selection, { type: 'resize', face, delta: 13 })
    expect(result).toMatchObject({ transform: { type: 'resize', face, delta: 23 }, snap: { kind: 'contact' } })
    const committed = resizePartFace(scene, selection, face, result.transform!.delta)
    expect(analyzePlacement(committed, selection)).toMatchObject([
      { moving: { bounds: { min: at(0, 0, 0), max: at(43, 50, 100) } }, relation: { kind: 'contact' } },
    ])
  })

  it('does not snap a disabled thickness face', () => {
    const scene = project([moving, board('above', at(10, 58, 50), 20, 10, 100)])
    const face = { axis: 'y' as const, side: 'max' as const }
    expect(snapTransform(scene, selection, { type: 'resize', face, delta: 4 }))
      .toEqual({ transform: { type: 'resize', face, delta: 0 } })
  })

  it('tries the next face when the nearest would create an invalid resize', () => {
    const scene = project([moving, obstacle('invalid', -3), obstacle('valid', 2)])
    const face = { axis: 'x' as const, side: 'max' as const }
    expect(snapTransform(scene, selection, { type: 'resize', face, delta: -21 })).toMatchObject({
      transform: { type: 'resize', face, delta: -18 },
      snap: { kind: 'contact', target: { selection: pickPart('valid') } },
    })
  })

  it('rejects faces past the anchor and reports an invalid grid and pointer resize', () => {
    const scene = project([moving, board('past-anchor', at(-3, 25, 50), 2, 50, 100)])
    const face = { axis: 'x' as const, side: 'max' as const }
    const input = { type: 'resize' as const, face, delta: -21 }
    expect(findCompatibleFaces(scene, selection, input)).toEqual([])
    expect(snapTransform(scene, selection, input)).toEqual({ reason: 'invalid-resize' })
  })

  it('keeps a valid pointer resize when grid rounding would put the handle on the anchor', () => {
    const scene = project([moving])
    const face = { axis: 'x' as const, side: 'max' as const }
    const input = { type: 'resize' as const, face, delta: -19 }
    const result = snapTransform(scene, selection, input)
    expect(result).toEqual({ transform: input })
    expect(resizePartFace(scene, selection, face, result.transform!.delta).looseParts[0].dimensions.width).toBe(1)
  })

  it('uses the real outer constituent part when resizing a parametric cabinet', () => {
    const cabinet = addUnit(project(), 'cabinet', { width: 400, height: 600, depth: 300, panelThickness: 18 }).units[0]
    const scene = project([board('target', at(245, 300, 0), 20, 20, 100)], [cabinet])
    const selected = pickUnit(cabinet.id)
    const face = { axis: 'x' as const, side: 'max' as const }
    const result = snapTransform(scene, selected, { type: 'resize', face, delta: 30 })
    expect(result).toMatchObject({ transform: { type: 'resize', face, delta: 35 }, snap: { kind: 'contact' } })
    const committed = resizeUnitFace(scene, cabinet.id, face, result.transform!.delta)
    expect(analyzePlacement(committed, selected)).toMatchObject([
      { target: { selection: pickPart('target') }, relation: { kind: 'contact' } },
    ])
  })
})
