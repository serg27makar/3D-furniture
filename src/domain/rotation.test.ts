import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { board, at } from '../test/placementFixtures'
import { partAabb } from '../geometry/aabb'
import { useEditorStore } from '../editor/store'
import { project } from '../test/placementFixtures'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import { isPartV2 } from './migrateProject'
import { createCustomTemplateSnapshot, instantiateCustomTemplate } from '../templates/customTemplates'
import { unit } from '../test/placementFixtures'
import { pickPart } from '../test/placementFixtures'
import { analyzePlacement } from '../geometry/relations'
import { partObb } from '../geometry/obb'
import { intersectionVertices } from '../scene/feedbackModel'
import { getResizeCage } from '../scene/resizeAdapter'
import type { PartV2 } from './types'
import { changePartPivot, getPartOrientation, getPivotOffset, rotationEdges } from './rotation'

describe('part rotation edge', () => {
  const part = board('door', at(100, 200, 300), 400, 600, 18)

  it('provides twelve distinct finished edge midpoints', () => {
    expect(rotationEdges).toHaveLength(12)
    const points = rotationEdges.map((edge) => getPivotOffset({ ...part, rotationEdge: edge }))
    expect(new Set(points.map((point) => JSON.stringify(point))).size).toBe(12)
    expect(points.filter((point) => point.y === 0 && Math.abs(point.x) === 200 && Math.abs(point.z) === 9)).toHaveLength(4)
  })

  it('uses banding in the finished edge location', () => {
    const edge = { axis: 'y', first: 'min', second: 'max' } as const
    const banded = { ...part, rotationEdge: edge, edgeBanding: { thickness: 2, sides: ['maxV' as const], includedInFinishedSize: false } }
    expect(getPivotOffset(banded)).toEqual({ x: -200, y: 0, z: 11 })
  })

  it('keeps the visible pose when choosing a new pivot after multi-axis rotation', () => {
    const rotated = { ...part, rotation: { x: 17, y: -25, z: 38 } }
    const changed = changePartPivot(rotated, { axis: 'y', first: 'min', second: 'max' })
    const point = new Vector3(20, 30, 5)
    const world = (p: PartV2) => {
      const pivot = getPivotOffset(p)
      return point.clone().sub(new Vector3(pivot.x, pivot.y, pivot.z)).applyQuaternion(getPartOrientation(p))
        .add(new Vector3(pivot.x + p.localPosition.x, pivot.y + p.localPosition.y, pivot.z + p.localPosition.z))
    }
    expect(world(changed).distanceTo(world(rotated))).toBeLessThan(0.0001)
  })

  it('rotates around the selected vertical edge in local space', () => {
    const edge = { axis: 'y', first: 'max', second: 'max' } as const
    const p = { ...part, rotationEdge: edge, edgeRotationAngle: 90 }
    const pivot = getPivotOffset(p)
    const moved = new Vector3(-200 - pivot.x, 0, 9 - pivot.z).applyQuaternion(getPartOrientation(p))
    expect(moved.x).toBeCloseTo(0)
    expect(moved.z).toBeCloseTo(400)
  })

  it('calculates the physical bounds around the selected edge', () => {
    const edge = { axis: 'y', first: 'max', second: 'max' } as const
    const bounds = partAabb({ ...part, rotationEdge: edge, edgeRotationAngle: 90 })
    expect(bounds.min.x).toBeCloseTo(282)
    expect(bounds.max.x).toBeCloseTo(300)
    expect(bounds.min.z).toBeCloseTo(309)
    expect(bounds.max.z).toBeCloseTo(709)
  })

  it('saves a selected edge and angle and rejects malformed data', () => {
    const edge = { axis: 'y', first: 'min', second: 'max' } as const
    const withEdge = { ...part, rotationEdge: edge, edgeRotationAngle: 72 }
    const loaded = parseProjectV2(serializeProject(project([withEdge])))
    expect(loaded.ok && loaded.project.looseParts[0].rotationEdge).toEqual(edge)
    expect(loaded.ok && loaded.project.looseParts[0].edgeRotationAngle).toBe(72)
    expect(isPartV2({ ...part, rotationEdge: { axis: 'y', first: 'other', second: 'max' } })).toBe(false)
    expect(isPartV2({ ...part, edgeRotationAngle: 72 })).toBe(false)
    expect(isPartV2({ ...part, rotationEdge: edge, edgeRotationAngle: Infinity })).toBe(false)
  })

  it('changes a selected pivot in one undoable store action', () => {
    const state = useEditorStore.getState
    state().replaceProject(project([part]))
    state().selectPart(part.id)
    const edge = { axis: 'y', first: 'min', second: 'max' } as const
    expect(state().setSelectedRotationEdge(edge)).toBe(true)
    expect(state().project.looseParts[0].rotationEdge).toEqual(edge)
    state().undo()
    expect(state().project.looseParts[0].rotationEdge).toBeUndefined()
    state().redo()
    expect(state().project.looseParts[0].rotationEdge).toEqual(edge)
  })

  it('keeps a hinge and its angle when a custom template is saved and reused', () => {
    const edge = { axis: 'y', first: 'min', second: 'max' } as const
    const source = { ...part, rotationEdge: edge, edgeRotationAngle: 75 }
    const template = createCustomTemplateSnapshot('Моя шафа', unit('Cabinet', at(0, 0, 0), [source]))
    const reused = instantiateCustomTemplate(project([]), template).units[0].parts[0]
    expect(reused.rotationEdge).toEqual(edge)
    expect(reused.edgeRotationAngle).toBe(75)
  })

  it('tests an opened door against its true oriented volume, not its AABB corner', () => {
    const hinged = { ...board('door', at(0, 0, 0), 20, 20, 20),
      rotationEdge: { axis: 'z', first: 'max', second: 'max' } as const, edgeRotationAngle: 45 }
    const phantom = board('phantom', at(-3, 8, 0), 2, 2, 2)
    const scene = project([hinged, phantom])
    const obb = partObb(hinged, at(0, 0, 0))
    expect(obb.center.x).toBeCloseTo(10)
    expect(obb.center.y).toBeCloseTo(10 - 10 * Math.SQRT2)
    expect(analyzePlacement(scene, pickPart('door'))).toEqual([])
    expect(intersectionVertices(scene, { moving: pickPart('door'), target: pickPart('phantom') })).toEqual([])
    const actual = project([hinged, board('inside', at(10, -4, 0), 2, 2, 2)])
    expect(analyzePlacement(actual, pickPart('door')).some(({ relation }) => relation.kind === 'interference')).toBe(true)
    expect(intersectionVertices(actual, { moving: pickPart('door'), target: pickPart('inside') })).toHaveLength(8)
  })

  it('hides world-aligned resize handles for an opened part and its unit', () => {
    const hinged = { ...board('door', at(0, 0, 0), 20, 20, 20),
      rotationEdge: { axis: 'z', first: 'max', second: 'max' } as const, edgeRotationAngle: 45 }
    expect(getResizeCage(project([hinged]), pickPart('door'))).toBeUndefined()
    const withUnit = project([])
    withUnit.units = [unit('Cabinet', at(0, 0, 0), [hinged])]
    expect(getResizeCage(withUnit, { type: 'unit', unitId: withUnit.units[0].id })).toBeUndefined()
  })
})
