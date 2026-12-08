import { describe, expect, it } from 'vitest'
import { movePart } from '../domain/transforms'
import { addUnit } from '../domain/units'
import { analyzePlacement } from '../geometry/relations'
import { snapTransform } from '../geometry/snapping'
import { at, board, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import * as feedback from './feedbackModel'

const moving = board('moving', at(10, 25, 50), 20, 50, 100)
const selected = pickPart(moving.id)
const targetAt = (x: number, y = 25) => board('target', at(x, y, 50), 10, 50, 100)
const relationsAt = (x: number, y?: number) =>
  analyzePlacement(project([moving, targetAt(x, y)]), selected, { maxGap: 15 })

describe('placement feedback', () => {
  it('marks the actual touching rectangle in green', () => {
    expect(feedback.getFeedbackModel(relationsAt(25))).toEqual({
      kind: 'contact', color: '#67e6a5', label: 'Впритул',
      area: { min: at(20, 0, 0), max: at(20, 50, 100) },
    })
  })

  it('marks the captured stop instead of the larger face already touching the support', () => {
    const sliding = board('sliding', at(0, 25, 50), 20, 50, 100)
    const support = board('support', at(0, -10, 50), 400, 20, 200)
    const stop = board('stop', at(48, 25, 50), 10, 50, 20)
    const scene = project([sliding, support, stop])
    const selection = pickPart('sliding')
    const { snap, transform } = snapTransform(scene, selection, { type: 'move', axes: ['x'], delta: at(28, 0, 0) })
    expect(snap).toMatchObject({ kind: 'contact', axis: 'x', movingSide: 'max', targetSide: 'min', target: { selection: pickPart('stop') } })
    const preview = movePart(scene, selection, transform!.position!)
    const relations = analyzePlacement(preview, selection)
    expect(relations).toHaveLength(2)
    expect(feedback.getFeedbackModel(relations, snap)).toEqual({
      kind: 'contact', color: '#67e6a5', label: 'Впритул',
      area: { min: at(43, 0, 40), max: at(43, 50, 60) },
    })
    expect(feedback.getFeedbackModel(relations)).toMatchObject({
      area: { min: at(23, 0, 0), max: at(43, 0, 100) },
    })
  })

  it('does not substitute another joint when a contact snap does not match the exact preview', () => {
    const scene = project([moving, targetAt(31.5)])
    const { snap } = snapTransform(scene, selected, { type: 'move', axes: ['x'], delta: at(5, 0, 0) })
    expect(snap?.kind).toBe('contact')
    const relations = relationsAt(25)
    const changedSide = { ...snap!, targetSide: 'max' } as const
    const changedAxis = { ...snap!, axis: 'z' } as const
    const changedMoving = { ...snap!, moving: { ...snap!.moving, selection: pickPart('another board') } }
    const changedTarget = { ...snap!, target: { ...snap!.target, selection: pickPart('target', 'other unit') } }
    for (const mismatched of [changedSide, changedAxis, changedMoving, changedTarget]) {
      expect(feedback.getFeedbackModel(relations, mismatched)).toBeUndefined()
    }
  })

  it('dimensions a yellow gap between the nearest points of the two faces', () => {
    expect(feedback.getFeedbackModel(relationsAt(31.5))).toEqual({
      kind: 'gap', color: '#f4d35e', label: 'Зазор 6,5 мм', from: at(20, 25, 50), to: at(26.5, 25, 50),
    })
  })

  it('dimensions a diagonal near miss and ignores bare edge contact', () => {
    expect(feedback.getFeedbackModel(relationsAt(28, 79))).toMatchObject({
      kind: 'gap', label: 'Зазор 5 мм', from: at(20, 50, 50), to: at(23, 54, 50),
    })
    expect(feedback.getFeedbackModel(relationsAt(25, 75))).toBeUndefined()
  })

  it('prioritizes positive-volume interference over a nearby valid contact', () => {
    expect(feedback.getFeedbackModel([...relationsAt(25), ...relationsAt(22)])).toEqual({
      kind: 'interference', color: '#ff5e74', label: 'Перетин 3 мм',
      overlaps: [{ min: at(17, 0, 0), max: at(20, 50, 100) }],
      pairs: [{ moving: pickPart('moving'), target: pickPart('target') }],
    })
  })

  it('computes the actual rotated intersection and rejects phantom AABB overlaps', () => {
    const rotated = { ...board('rotated', at(0, 0, 0), 20, 20, 20), rotation: at(0, 0, 45) }
    const inside = board('inside', at(0, 0, 0), 10, 10, 10)
    const scene = project([rotated, inside])
    const result = feedback.getInterferenceFeedback(analyzePlacement(scene, pickPart('rotated')))!
    const vertices = feedback.intersectionVertices(scene, result.pairs[0])!
    expect(vertices).toHaveLength(8)
    expect(vertices.every((p) => Math.abs(p.x) <= 5.000001 && Math.abs(p.y) <= 5.000001)).toBe(true)
    const phantom = board('inside', at(13, 13, 0), 2, 2, 2)
    const miss = project([rotated, phantom])
    expect(feedback.intersectionVertices(miss, { moving: pickPart('rotated'), target: pickPart('inside') })).toEqual([])
  })

  it('clips both rotated boxes rather than drawing their envelopes', () => {
    const a = { ...board('a', at(0, 0, 0), 20, 20, 20), rotation: at(0, 0, 45) }
    const b = { ...board('b', at(10, 0, 0), 20, 20, 20), rotation: at(0, 0, -45) }
    const vertices = feedback.intersectionVertices(project([a, b]), { moving: pickPart('a'), target: pickPart('b') })!
    expect(vertices.length).toBeGreaterThanOrEqual(4)
    for (const p of vertices) {
      expect(Math.abs(p.x) + Math.abs(p.y)).toBeLessThanOrEqual(10 * Math.SQRT2 + 1e-6)
      expect(Math.abs(p.x - 10) + Math.abs(p.y)).toBeLessThanOrEqual(10 * Math.SQRT2 + 1e-6)
    }
  })

  it('uses unit offsets and asymmetric finished edge banding', () => {
    const rotated = { ...board('rotated', at(0, 0, 0), 20, 20, 20), rotation: at(0, 0, 45) }
    rotated.edgeBanding.sides = ['maxU']
    const other = board('other', at(100, 0, 0), 4, 4, 4)
    const scene = project([other], [unit('u', at(100, 0, 0), [rotated])])
    const result = feedback.getInterferenceFeedback(analyzePlacement(scene, pickPart('rotated', 'u')))!
    const vertices = feedback.intersectionVertices(scene, result.pairs[0])!
    expect(vertices).toHaveLength(8)
    expect(vertices.every((p) => p.x >= 98 - 1e-6 && p.x <= 102 + 1e-6)).toBe(true)
  })

  it('uses a distinct label for a captured coplanar face', () => {
    const cabinet = addUnit(project(), 'cabinet').units[0]
    const neighbor = { ...cabinet, id: 'neighbor', position: at(800, 0, 10) }
    const input = project([], [cabinet, neighbor])
    const result = snapTransform(input, pickUnit(cabinet.id), { type: 'move', axes: ['z'], delta: at(0, 0, 9) })
    expect(result.snap?.kind).toBe('alignment')
    expect(feedback.getFeedbackModel([], result.snap)).toMatchObject({
      kind: 'alignment', color: '#67e6a5', label: 'Грані вирівняно',
    })
  })

  it('ignores an unchanged valid sibling joint and still shows a new overlap', () => {
    const unit = addUnit(project(), 'cabinet').units[0]
    const shelf = unit.parts.find(({ role }) => role === 'shelf-1')!
    const selection = pickPart(shelf.id, unit.id)
    const baseline = analyzePlacement(project([], [unit]), selection, { maxGap: 15 })
    expect(baseline.some(({ relation }) => relation.kind === 'contact')).toBe(true)
    expect(feedback.getFeedbackModel(baseline, undefined, baseline)).toBeUndefined()
    expect(feedback.getFeedbackModel([...baseline, ...relationsAt(22)], undefined, baseline))
      .toMatchObject({ kind: 'interference' })
  })
})
