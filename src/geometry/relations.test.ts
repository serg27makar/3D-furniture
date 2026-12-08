import { describe, expect, it } from 'vitest'
import { addUnit } from '../domain/units'
import { at, board, box, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import { analyzePlacement, compareAabbs } from './relations'

const base = box([0, 20], [0, 50], [0, 100])

describe('exact part relations', () => {
  it.each([
    { title: 'a projected face gap', other: box([25, 35], [10, 20], [3, 23]),
      expected: { axes: at(5, 0, 0), distance: 5, normalAxis: 'x' } },
    { title: 'a diagonal gap without a face dimension', other: box([23, 30], [54, 70], [0, 100]),
      expected: { axes: at(3, 4, 0), distance: 5 } },
    { title: 'a gap with touching, not overlapping, projections', other: box([25, 35], [50, 65], [10, 40]),
      expected: { axes: at(5, 0, 0), distance: 5 } },
  ])('measures $title', ({ other, expected }) => {
    expect(compareAabbs(base, other)).toEqual({ kind: 'gap', gap: expected })
  })

  it.each([
    { title: 'face', other: box([20, 40], [10, 20], [3, 23]),
      expected: { kind: 'face', axis: 'x', movingSide: 'max', bounds: box([20, 20], [10, 20], [3, 23]) } },
    { title: 'negative-side face', other: box([-5, 0], [10, 20], [3, 23]),
      expected: { kind: 'face', axis: 'x', movingSide: 'min', bounds: box([0, 0], [10, 20], [3, 23]) } },
    { title: 'edge', other: box([20, 40], [50, 60], [3, 23]),
      expected: { kind: 'edge', bounds: box([20, 20], [50, 50], [3, 23]) } },
    { title: 'corner', other: box([20, 40], [50, 60], [100, 120]),
      expected: { kind: 'corner', bounds: box([20, 20], [50, 50], [100, 100]) } },
  ])('classifies zero-volume $title contact', ({ other, expected }) => {
    expect(compareAabbs(base, other)).toEqual({ kind: 'contact', contact: expected })
  })

  it.each([
    { title: 'ordinary overlap', other: box([18, 45], [5, 45], [-20, 120]), depth: at(2, 40, 100),
      overlap: box([18, 20], [5, 45], [0, 100]), minimum: { axis: 'x', distance: 2, delta: at(-2, 0, 0) } },
    { title: 'contained part', other: box([7, 11], [10, 20], [30, 50]), depth: at(4, 10, 20),
      overlap: box([7, 11], [10, 20], [30, 50]), minimum: { axis: 'x', distance: 11, delta: at(11, 0, 0) } },
    { title: 'identical boxes with tied exits', other: box([0, 20], [0, 20], [0, 20]), depth: at(20, 20, 20),
      overlap: box([0, 20], [0, 20], [0, 20]), minimum: { axis: 'x', distance: 20, delta: at(-20, 0, 0) } },
  ])('reports overlap depth and separation for $title', ({ title, other, depth, overlap, minimum }) => {
    const a = title === 'identical boxes with tied exits' ? box([0, 20], [0, 20], [0, 20]) : base
    expect(compareAabbs(a, other)).toEqual({
      kind: 'interference', interferenceDepth: depth, overlap, minimumTranslation: minimum,
    })
  })

  it.each([
    { title: 'absorbs decimal addition noise', edge: 0.1 + 0.2, kind: 'contact' },
    { title: 'keeps real sub-millimeter overlap', edge: 0.300001, kind: 'interference' },
    { title: 'keeps real sub-millimeter separation', edge: 0.299999, kind: 'gap' },
  ])('$title', ({ edge, kind }) => {
    expect(compareAabbs(box([0, edge], [0, 10], [0, 10]), box([0.3, 20], [0, 10], [0, 10])).kind).toBe(kind)
  })

  it('rejects inverted and non-finite bounds', () => {
    expect(() => compareAabbs(base, box([20, 10], [0, 10], [0, 10]))).toThrow(RangeError)
    expect(() => compareAabbs(base, box([0, Infinity], [0, 10], [0, 10]))).toThrow(RangeError)
  })
})

describe('placement analysis', () => {
  it('distinguishes overlapping envelopes from rotated finished boxes', () => {
    const moving = { ...board('moving', at(0, 0, 0), 100, 10, 10), rotation: at(0, 0, 45) }
    const target = { ...board('target', at(-10, 10, 0), 100, 10, 10), rotation: at(0, 0, 45) }
    expect(analyzePlacement(project([moving, target]), pickPart('moving'))).toEqual([])
    expect(analyzePlacement(project([moving, { ...target, localPosition: at(-6, 6, 0) }]), pickPart('moving')))
      .toMatchObject([{ relation: { kind: 'interference' } }])
  })

  it('rotates asymmetric edge banding with the part', () => {
    const moving = { ...board('moving', at(0, 0, 0), 100, 10, 10), thicknessAxis: 'z' as const, rotation: at(0, 0, 45) }
    const target = { ...board('target', at(-8, 8, 0), 100, 10, 10), rotation: at(0, 0, 45) }
    expect(analyzePlacement(project([moving, target]), pickPart('moving'))).toEqual([])
    moving.edgeBanding = { sides: ['maxV'], thickness: 2, includedInFinishedSize: false }
    expect(analyzePlacement(project([moving, target]), pickPart('moving')))
      .toMatchObject([{ relation: { kind: 'interference' } }])
  })

  it('uses the oriented distance for clearance and detects rotated contact', () => {
    const moving = { ...board('moving', at(0, 0, 0), 100, 10, 10), rotation: at(0, 0, 45) }
    const other = (distance: number) => ({ ...board('target', at(-distance / Math.SQRT2, distance / Math.SQRT2, 0), 100, 10, 10), rotation: at(0, 0, 45) })
    expect(analyzePlacement(project([moving, other(10)]), pickPart('moving'))[0].relation.kind).toBe('contact')
    const scene = project([moving, other(12)])
    expect(analyzePlacement(scene, pickPart('moving'), { maxGap: 1.99 })).toEqual([])
    const relation = analyzePlacement(scene, pickPart('moving'), { maxGap: 2.01 })[0].relation
    expect(relation.kind).toBe('gap')
    if (relation.kind === 'gap') expect(relation.gap.distance).toBeCloseTo(2)
  })

  it('handles arbitrary 3D rotations and translated unit parts', () => {
    const panel = { ...board('a', at(10, 20, 30), 80, 10, 20), rotation: at(25, 35, 40) }
    const other = { ...panel, id: 'b', localPosition: at(110, 220, 330) }
    const scene = project([other], [unit('u', at(100, 200, 300), [panel])])
    expect(analyzePlacement(scene, pickPart('a', 'u'))).toMatchObject([{ relation: { kind: 'interference' } }])
  })

  const cabinet = {
    ...addUnit(project(), 'cabinet', { width: 400, height: 600, depth: 300, panelThickness: 18, shelfCount: 0 }).units[0],
    position: at(1000, 20, -500),
  }

  it.each([
    { title: 'accepts a loose board inside the compartment', x: 1000, expected: [] },
    { title: 'finds the actual right panel across units', x: 1150, expected: ['right'] },
  ])('$title', ({ x, expected }) => {
    const scene = project([board('loose', at(x, 250, -500), 100, 18, 100)], [cabinet])
    const partsById = new Map(cabinet.parts.map((part) => [part.id, part.role]))
    expect(analyzePlacement(scene, pickPart('loose')).filter(({ relation }) => relation.kind === 'interference')
      .map(({ target }) => partsById.get(target.selection.partId))).toEqual(expected)
  })

  it('skips an entire selected unit’s internal joints, but checks siblings for a selected part', () => {
    const panel = board('selected', at(0, 0, 0), 20, 20, 20)
    const sibling = board('sibling', at(20, 0, 0), 20, 20, 20)
    const built = unit('u', at(1000, 20, -500), [panel, sibling])
    expect(analyzePlacement(project([], [built]), pickUnit('u'))).toEqual([])
    expect(analyzePlacement(project([], [built]), pickPart('selected', 'u'))).toMatchObject([
      { target: { selection: pickPart('sibling', 'u') }, relation: { kind: 'contact', contact: { kind: 'face' } } },
    ])
    const shifted = { ...built, parts: [panel, { ...sibling, localPosition: at(19, 0, 0) }] }
    expect(analyzePlacement(project([], [shifted]), pickPart('selected', 'u'))).toMatchObject([
      { target: { selection: pickPart('sibling', 'u') }, relation: { kind: 'interference', interferenceDepth: at(1, 20, 20) } },
    ])
  })

  it('includes only exact part gaps within the requested distance and skips excluded targets', () => {
    const scene = project([
      board('moving', at(0, 0, 0), 20, 20, 20), board('near', at(32, 0, 0), 20, 20, 20),
      board('diagonal', at(32, 32, 0), 20, 20, 20), board('hidden', at(18, 0, 0), 20, 20, 20),
    ])
    const placements = analyzePlacement(scene, pickPart('moving'), {
      maxGap: 15, exclude: (entity) => entity.type === 'part' && entity.partId === 'hidden',
    })
    expect(placements).toMatchObject([
      { target: { selection: pickPart('near') }, relation: { kind: 'gap', gap: { distance: 12, normalAxis: 'x' } } },
    ])
  })

  it('retains a measured gap at the clearance boundary despite world-coordinate roundoff', () => {
    const banded = board('moving', at(990.3, 0, 0), 20, 20, 20)
    banded.edgeBanding = { sides: ['maxU'], thickness: 0.3, includedInFinishedSize: false }
    const scene = project([banded, board('target', at(1020.6, 0, 0), 10, 20, 20)])
    expect(analyzePlacement(scene, pickPart('moving'), { maxGap: 15 })).toMatchObject([
      { target: { selection: pickPart('target') }, relation: { kind: 'gap', gap: { normalAxis: 'x' } } },
    ])
  })

  it.each([{ center: 5.3, kind: 'contact' }, { center: 5.299999, kind: 'interference' }])(
    'distinguishes world-origin cancellation from real overlap at x=$center', ({ center, kind }) => {
      const owner = unit('u', at(-200, 0, 0), [board('child', at(190.3, 25, 50), 20, 50, 100)])
      const scene = project([board('target', at(center, 25, 50), 10, 50, 100)], [owner])
      expect(analyzePlacement(scene, pickPart('child', 'u'))).toMatchObject([{ relation: { kind } }])
    },
  )

  it.each([NaN, Infinity, -Infinity, -1])('keeps interference when maxGap is %s', (maxGap) => {
    const scene = project([board('a', at(0, 0, 0), 20, 20, 20), board('b', at(10, 0, 0), 20, 20, 20)])
    expect(analyzePlacement(scene, pickPart('a'), { maxGap })).toMatchObject([{ relation: { kind: 'interference' } }])
  })
})
