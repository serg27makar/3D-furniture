import { Euler, Quaternion } from 'three'
import { describe, expect, it } from 'vitest'
import { partAabb } from '../geometry/aabb'
import { moveGroup, rotateGroup, scaleGroup } from './groupTransforms'
import { isProjectV2 } from './migrateProject'
import type { FurnitureProjectV2, PartV2 } from './types'

function fixture() {
  const part: PartV2 = {
    id: 'a', name: 'Part', kind: 'panel', role: 'panel', localPosition: { x: 0, y: 0, z: 0 },
    dimensions: { width: 2, height: 2, depth: 2 }, thicknessAxis: 'z',
    material: { id: 'm', name: 'M', color: '#fff', thickness: 2 },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: true },
  }
  const project: FurnitureProjectV2 = {
    version: 2, name: 'test',
    units: [
      { id: 'u1', name: 'U1', templateId: 'test', templateVersion: 1, position: { x: 10, y: 0, z: 0 }, params: {}, parts: [part] },
      { id: 'u2', name: 'U2', templateId: 'test', templateVersion: 1, position: { x: -10, y: 0, z: 0 }, params: {}, parts: [{ ...part, id: 'b' }] },
    ],
    looseParts: [{ ...part, id: 'c', localPosition: { x: 0, y: 0, z: 0 } }, { ...part, id: 'd' }],
  }
  const selections = [{ type: 'part', unitId: 'u1', partId: 'a' }, { type: 'part', unitId: 'u2', partId: 'b' }, { type: 'part', partId: 'c' }] as const
  return { project, selections }
}

describe('group transforms', () => {
  it('moves parts across owners once without mutating the project', () => {
    const { project, selections } = fixture()
    const before = structuredClone(project)
    const moved = moveGroup(project, [...selections, selections[0]], { x: 3, y: 4, z: -2 })
    expect(moved.units.map((unit) => unit.parts[0].localPosition)).toEqual([{ x: 3, y: 4, z: -2 }, { x: 3, y: 4, z: -2 }])
    expect(moved.looseParts[0].localPosition).toEqual({ x: 3, y: 4, z: -2 })
    expect(moved.looseParts[1]).toBe(project.looseParts[1])
    expect(project).toEqual(before)
    expect(isProjectV2(moved)).toBe(true)
  })

  it('rotates positions about the common world bounds and composes orientation in world space', () => {
    const { project, selections } = fixture()
    project.units[0].parts[0].rotation = { x: 40, y: 20, z: 0 }
    // Use symmetric geometry so the bounds center remains at the origin.
    project.units[1].parts[0].rotation = { x: 40, y: 20, z: 0 }
    const rotated = rotateGroup(project, selections, { x: 0, y: 0, z: 90 })
    const a = rotated.units[0].parts[0]
    expect(a.localPosition.x).toBeCloseTo(-10)
    expect(a.localPosition.y).toBeCloseTo(10)
    expect(rotated.units[1].parts[0].localPosition.y).toBeCloseTo(-10)
    const expected = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2)).multiply(new Quaternion().setFromEuler(new Euler(40 * Math.PI / 180, 20 * Math.PI / 180, 0)))
    const actual = new Quaternion().setFromEuler(new Euler(a.rotation!.x * Math.PI / 180, a.rotation!.y * Math.PI / 180, a.rotation!.z * Math.PI / 180))
    expect(Math.abs(actual.dot(expected))).toBeCloseTo(1)
    expect(isProjectV2(rotated)).toBe(true)
  })

  it('uniformly scales finished banding and positions about the world bounds center', () => {
    const { project, selections } = fixture()
    project.looseParts[0].edgeBanding = { sides: ['maxU'], thickness: 1, includedInFinishedSize: false }
    const before = partAabb(project.looseParts[0])
    const scaled = scaleGroup(project, selections, 2)
    const after = partAabb(scaled.looseParts[0])
    expect(after.max.x - after.min.x).toBeCloseTo(2 * (before.max.x - before.min.x))
    expect(scaled.units[0].parts[0].localPosition.x).toBeCloseTo(10)
    expect(scaled.units[1].parts[0].localPosition.x).toBeCloseTo(-10)
    expect(scaled.looseParts[0].edgeBanding.thickness).toBe(2)
    expect(scaled.units[0].parts[0].materialThicknessOverride).toBe(true)
    expect(isProjectV2(scaled)).toBe(true)
  })

  it('ignores missing targets and returns the original for no-ops', () => {
    const { project, selections } = fixture()
    expect(moveGroup(project, [{ type: 'part', unitId: 'missing', partId: 'c' }], { x: 1, y: 0, z: 0 })).toBe(project)
    expect(moveGroup(project, selections, { x: 0, y: 0, z: 0 })).toBe(project)
    expect(rotateGroup(project, selections, { x: 360, y: 0, z: 0 })).toBe(project)
    expect(scaleGroup(project, [], 2)).toBe(project)
    expect(scaleGroup(project, selections, 1)).toBe(project)
  })

  it('rejects invalid parameters and overflow atomically', () => {
    const { project, selections } = fixture()
    const before = structuredClone(project)
    expect(() => moveGroup(project, selections, { x: NaN, y: 0, z: 0 })).toThrow()
    expect(() => rotateGroup(project, selections, { x: 0, y: Infinity, z: 0 })).toThrow()
    for (const factor of [0, -1, Infinity, Number.MAX_VALUE, Number.MIN_VALUE]) {
      expect(() => scaleGroup(project, selections, factor)).toThrow()
    }
    expect(project).toEqual(before)
  })
})