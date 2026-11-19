import { beforeEach, describe, expect, it } from 'vitest'
import { getFinishedPartBounds } from '../domain/edgeBanding'
import { useEditorStore } from '../editor/store'
import { analyzePlacement } from '../geometry/relations'
import { at, board, pickPart, project } from '../test/placementFixtures'
import { beginResizeDrag, getResizeCage } from './resizeAdapter'

const state = useEditorStore.getState

describe('resize cage', () => {
  beforeEach(() => state().newProject())

  it('retains a face-snapped preview and its capture when a later resize is invalid', () => {
    const selected = pickPart('moving')
    state().replaceProject(project([board('moving', at(10, 25, 50), 20, 50, 100), board('target', at(48, 25, 50), 10, 50, 100)]))
    state().selectPart(selected.partId)
    const orbit = { enabled: true }
    const drag = beginResizeDrag(getResizeCage(state().project, selected)!, { axis: 'x', side: 'max' }, orbit)!
    drag.preview(0.013)
    const valid = state()
    expect(valid.project.looseParts[0].dimensions.width).toBe(43)
    expect(valid.preview?.snap).toMatchObject({ kind: 'contact', target: { selection: pickPart('target') } })
    expect(analyzePlacement(valid.project, selected)).toMatchObject([{ relation: { kind: 'contact' } }])
    drag.preview(-0.019)
    expect(state()).toBe(valid)
    expect(orbit.enabled).toBe(false)
    drag.commit()
    expect(state().project).toBe(valid.project)
    expect(state().history.undoStack).toHaveLength(1)
    expect(orbit.enabled).toBe(true)
  })

  it('places six handles at the translated finished faces, including asymmetric banding', () => {
    state().addUnit('cabinet')
    const [unit] = state().project.units
    const shelf = unit.parts.find(({ role }) => role === 'shelf-1')!
    state().selectPart(shelf.id, unit.id)
    state().updateSelected({ edgeBanding: { sides: ['minU'], thickness: 2, includedInFinishedSize: false } })
    state().moveUnit(unit.id, { x: 100, y: 20, z: -60 })

    const cage = getResizeCage(state().project, state().selection)!
    expect(cage.handles.map(({ axis, side, position, disabled }) => [axis, side, position, disabled])).toEqual([
      ['x', 'min', [-0.284, 0.479, -0.051], false], ['x', 'max', [0.482, 0.479, -0.051], false],
      ['y', 'min', [0.099, 0.470, -0.051], true], ['y', 'max', [0.099, 0.488, -0.051], true],
      ['z', 'min', [0.099, 0.479, -0.252], false], ['z', 'max', [0.099, 0.479, 0.150], false],
    ])
  })

  it('keeps the corner-bench resize handles on actual finished faces of both arms', () => {
    state().addUnit('corner-bench')
    const [bench] = state().project.units
    state().moveUnit(bench.id, { x: 100, y: 20, z: -60 })
    const cage = getResizeCage(state().project, state().selection)!
    expect(cage.handles.every(({ disabled }) => !disabled)).toBe(true)
    expect(cage.handles.find(({ axis, side }) => axis === 'x' && side === 'max')?.position)
      .toEqual([0.8, 0.48, -0.47])
    expect(cage.handles.find(({ axis, side }) => axis === 'z' && side === 'max')?.position)
      .toEqual([-0.35, 0.48, 0.6])
  })

  it('keeps the arm-end grips over solid parts when the backs are taller than the seats', () => {
    state().addUnit('corner-bench')
    state().resizeUnit(state().project.units[0].id, { totalHeight: 1400 })
    const [bench] = state().project.units
    const cage = getResizeCage(state().project, state().selection)!
    const bounds = bench.parts.map(getFinishedPartBounds)
    for (const handle of cage.handles) {
      const grip = handle.position.map((coordinate) => coordinate * 1000)
      const axes = ['x', 'y', 'z'] as const
      expect(bounds.some((part) => axes.every((axis, index) => axis === handle.axis
        ? Math.abs(grip[index] - part[handle.side][axis]) < 1e-6
        : part.min[axis] <= grip[index] && grip[index] <= part.max[axis],
      )), `${handle.side} ${handle.axis}`).toBe(true)
    }
  })

  it('keeps the last bench preview when further shrinking would cut into a custom part', () => {
    state().addUnit('corner-bench')
    const [bench] = state().project.units
    const added = { ...bench.parts[0], id: 'added', role: 'custom-board',
      localPosition: { x: 0, y: 50, z: 0 }, dimensions: { width: 1300, height: 18, depth: 100 } }
    state().replaceProject({ ...state().project, units: [{ ...bench, parts: [...bench.parts, added] }] })
    state().selectUnit(bench.id)
    const cage = getResizeCage(state().project, state().selection)!
    const drag = beginResizeDrag(cage, { axis: 'x', side: 'max' }, { enabled: true })!
    drag.preview(0.1)
    const last = state().project
    expect(last.units[0].params.rightLength).toBe(1500)
    drag.preview(-0.2)
    expect(state().project).toBe(last)
    drag.commit()
    expect(state().project).toBe(last)
    expect(last.units[0].parts.find(({ id }) => id === added.id)).toEqual(added)
    expect(state().resizeUnitFace(bench.id, { axis: 'x', side: 'max' }, -300)).toBe(false)
    expect(state().error).toContain('не вміщуються')
    expect(state().project).toBe(last)
  })

  it('previews a snapped part face resize from its opposing face and records one undo entry', () => {
    state().addBoard()
    const before = state().project
    const cage = getResizeCage(before, state().selection)!
    const orbit = { enabled: true }
    const drag = beginResizeDrag(cage, { axis: 'x', side: 'min' }, orbit)!
    expect(orbit.enabled).toBe(false)

    drag.preview(-0.035)
    expect(getResizeCage(state().project, state().selection)!.handles[1].position).toEqual(cage.handles[1].position)
    expect(state().project.looseParts[0].dimensions.width).toBe(before.looseParts[0].dimensions.width + 40)
    const firstFrame = state()
    drag.preview(-0.042)
    expect(state()).toBe(firstFrame)
    drag.preview(-0.064)
    expect(state().project.looseParts[0].dimensions.width).toBe(before.looseParts[0].dimensions.width + 60)
    expect(state().history.undoStack).toHaveLength(1)

    drag.commit()
    expect(orbit.enabled).toBe(true)
    expect(state().history.undoStack).toHaveLength(2)
    const after = state().project
    state().undo()
    expect(state().project).toBe(before)
    state().redo()
    expect(state().project).toBe(after)
  })

  it('resizes the actual finished unit envelope and retains an edited construction', () => {
    state().addUnit('cabinet')
    state().addShelf()
    const unit = state().project.units[0]
    const added = unit.parts.filter(({ kind }) => kind === 'shelf').at(-1)!
    const edited = {
      ...unit,
      position: { x: 20, y: 60, z: 0 },
      parts: unit.parts.filter(({ role }) => role !== 'right').map((part) => part.id === added.id
        ? { ...part, localPosition: { ...part.localPosition, y: 250 } }
        : part).concat({ ...added, id: 'custom', role: 'custom', kind: 'board',
        localPosition: { x: 0, y: 950, z: 0 }, dimensions: { width: 600, height: 18, depth: 300 } }),
    }
    state().replaceProject({ ...state().project, units: [edited] })
    state().selectUnit(unit.id)
    const cage = getResizeCage(state().project, state().selection)!
    const orbit = { enabled: true }
    const drag = beginResizeDrag(cage, { axis: 'y', side: 'max' }, orbit)!
    expect(cage.handles[3].position[1]).toBe(1.019)

    drag.preview(0.097)
    const after = state().project.units[0]
    const preview = getResizeCage(state().project, state().selection)!
    expect(preview.handles[2].position[1]).toBe(0.060)
    expect(preview.handles[3].position[1]).toBeCloseTo(1.119)
    expect(after.parts.map(({ id }) => id)).toEqual(edited.parts.map(({ id }) => id))
    expect(after.parts.find(({ id }) => id === 'custom')).toMatchObject({ dimensions: { width: 600, height: 18, depth: 300 } })
    // The edited lower shelf starts 205 mm into the 810 mm opening. The 959 mm
    // physical envelope expands by 100 mm, so nominal cabinet height grows by 900 * 100 / 959.
    const shelfCenter = 45 + (205 / 810) * (810 + 900 * 100 / 959)
    expect(after.parts.find(({ id }) => id === added.id)!.localPosition.y).toBeCloseTo(shelfCenter, 9)

    state().selectPart(added.id, unit.id)
    expect(state().project.units[0]).toEqual(edited)
    expect(state().preview).toBeNull()
    expect(orbit.enabled).toBe(true)
    drag.preview(0.2)
    drag.commit()
    expect(state().project.units[0]).toEqual(edited)
    expect(state().history.undoStack).toHaveLength(0)
  })

  it.each(['min', 'max'] as const)('never starts a drag on the %s thickness face', (side) => {
    state().addBoard()
    const before = state()
    const cage = getResizeCage(before.project, before.selection)!
    const orbit = { enabled: true }
    expect(beginResizeDrag(cage, { axis: 'y', side }, orbit)).toBeUndefined()
    expect(orbit.enabled).toBe(true)
    expect(state()).toBe(before)
  })

  it('keeps the last valid preview and accepts later valid changes after a rejected frame', () => {
    state().addBoard()
    const before = state().project
    const cage = getResizeCage(before, state().selection)!
    const orbit = { enabled: true }
    const drag = beginResizeDrag(cage, { axis: 'z', side: 'max' }, orbit)!
    drag.preview(0.08)
    const valid = state()
    drag.preview(-20)
    expect(state()).toBe(valid)
    expect(orbit.enabled).toBe(false)
    drag.preview(0.12)
    expect(state().project.looseParts[0].dimensions.depth).toBe(420)
    drag.commit()
    expect(orbit.enabled).toBe(true)
    expect(state().history.undoStack).toHaveLength(2)
    state().undo()
    expect(state().project).toBe(before)
  })
})
