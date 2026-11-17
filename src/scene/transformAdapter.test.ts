import { beforeEach, describe, expect, it } from 'vitest'
import type { Position } from '../domain/types'
import { useEditorStore } from '../editor/store'
import { analyzePlacement } from '../geometry/relations'
import { at, board, pickPart, project, supportedBoardProject, unit } from '../test/placementFixtures'
import { getFeedbackModel } from './feedbackModel'
import { beginMoveDrag, getMoveTarget } from './transformAdapter'

const state = useEditorStore.getState

function selectCabinet() {
  state().addUnit('cabinet')
  const [unit] = state().project.units
  state().moveUnit(unit.id, { x: 1203, y: -10, z: -507 })
  return state().project.units[0]
}

function selectedTarget() {
  return getMoveTarget(state().project, state().selection)!
}

function previewGridPosition(proxy: Position, handle: Parameters<typeof beginMoveDrag>[1]) {
  const { faceSnap } = state()
  state().setFaceSnap(false)
  const drag = beginMoveDrag(selectedTarget(), handle, null)
  try {
    drag.preview(proxy)
    return selectedTarget().position
  } finally {
    drag.cancel()
    state().setFaceSnap(faceSnap)
  }
}

describe('the Move proxy adapter', () => {
  beforeEach(() => state().newProject())

  it('projects a translated unit at the center of its cabinet', () => {
    selectCabinet()
    expect(selectedTarget()).toMatchObject({
      position: { x: 1203, y: -10, z: -507 },
      origin: { x: 1.203, y: 0.44, z: -0.507 },
    })
  })

  it('converts scene units and snaps in 10 mm steps from the exact initial position on an axis', () => {
    selectCabinet()
    expect(previewGridPosition({ x: 1.228, y: 1.3, z: 0 }, 'X'))
      .toEqual({ x: 1233, y: -10, z: -507 })
    expect(previewGridPosition({ x: 1.178, y: 1.3, z: 0 }, 'X'))
      .toEqual({ x: 1173, y: -10, z: -507 })
    expect(previewGridPosition({ x: 1.199, y: 1.3, z: 0 }, 'X'))
      .toEqual({ x: 1203, y: -10, z: -507 })
  })

  it('projects a part relative to its owner and converts a world plane drag into local millimeters', () => {
    const unit = selectCabinet()
    const part = unit.parts.find(({ role }) => role === 'shelf-1')!
    state().selectPart(part.id, unit.id)
    const target = selectedTarget()
    expect(target.origin).toEqual({ x: 1.203, y: 0.449, z: -0.498 })
    expect(previewGridPosition({ x: 1.215, y: 0.7, z: -0.514 }, 'XZ'))
      .toEqual({ x: 10, y: 459, z: -11 })
  })

  it('uses world positions for a loose part', () => {
    state().addBoard()
    state().updateSelected({ localPosition: { x: -135, y: 410, z: 86 } })
    const target = selectedTarget()
    expect(target.origin).toEqual({ x: -0.135, y: 0.41, z: 0.086 })
    expect(previewGridPosition({ x: 0.5, y: 0.42, z: 0.064 }, 'YZ'))
      .toEqual({ x: -135, y: 420, z: 66 })
  })
})

describe('a Move drag', () => {
  beforeEach(() => state().newProject())

  it('uses the authoritative local position for the preview and the one committed contact', () => {
    const child = board('child', at(4088.3, 25, 50), 20, 50, 100)
    state().replaceProject(project([board('target', at(5.3, 25, 50), 10, 50, 100)], [unit('u', at(2, 0, 0), [child])]))
    const selected = pickPart('child', 'u')
    state().selectPart(selected.partId, selected.unitId)
    const target = selectedTarget()
    const drag = beginMoveDrag(target, 'X', null)
    drag.preview({ ...target.origin, x: target.origin.x - 4.1 })
    const preview = state().project
    expect(preview.units[0].parts[0].localPosition.x).toBeCloseTo(-11.7, 12)
    expect(analyzePlacement(preview, selected)).toMatchObject([{ relation: { kind: 'contact', contact: { kind: 'face' } } }])
    expect(state().history.undoStack).toHaveLength(0)
    drag.commit()
    expect(state().project).toBe(preview)
    expect(state().history.undoStack).toHaveLength(1)
  })

  it('reports the foreign gap during an XY drag that preserves a zero-delta sibling contact', () => {
    state().replaceProject(supportedBoardProject())
    const selection = pickPart('Sliding board', 'Cabinet')
    state().selectPart(selection.partId, selection.unitId)
    const target = selectedTarget()
    const drag = beginMoveDrag(target, 'XY', null)
    try {
      drag.preview({ ...target.origin, x: 0.02 })
      const { project, preview } = state()
      expect(project.units[0].parts[0].localPosition).toEqual(at(20, 459, 9))
      expect(preview?.snap).toMatchObject({
        kind: 'contact', axis: 'y', delta: 0, movingSide: 'min', targetSide: 'max',
        target: { selection: pickPart('Sibling support', 'Cabinet') },
      })
      const baseline = analyzePlacement(preview!.project, selection, { maxGap: 15 })
      const relations = analyzePlacement(project, selection, { maxGap: 15 })
      expect(getFeedbackModel(relations, preview?.snap, baseline)).toEqual({
        kind: 'gap', color: '#f4d35e', label: 'Зазор 13 мм',
        from: at(20, 459, 109), to: at(20, 459, 122),
      })
    } finally {
      drag.cancel()
    }
  })

  it('keeps grid movement when face capture is disabled for the session', () => {
    state().replaceProject(project([board('moving', at(10, 25, 50), 20, 50, 100), board('target', at(38, 25, 50), 10, 50, 100)]))
    state().selectPart('moving')
    state().setFaceSnap(false)
    try {
      const target = selectedTarget()
      const drag = beginMoveDrag(target, 'X', null)
      drag.preview({ ...target.origin, x: target.origin.x + 0.011 })
      expect(state().project.looseParts[0].localPosition.x).toBe(20)
      expect(state().preview?.snap).toBeUndefined()
      drag.commit()
    } finally {
      state().setFaceSnap(true)
    }
  })

  it('previews many frames and commits a single undo entry on release', () => {
    const unit = selectCabinet()
    const before = state().project
    const orbit = { enabled: true }
    const drag = beginMoveDrag(selectedTarget(), 'X', orbit)
    expect(orbit.enabled).toBe(false)
    const history = state().history
    drag.preview({ x: 1.225, y: 0.44, z: -0.507 })
    drag.preview({ x: 1.244, y: 0.44, z: -0.507 })
    expect(state().project.units[0].position).toEqual({ x: 1243, y: -10, z: -507 })
    expect(state().project.units[0].parts).toBe(unit.parts)
    expect(state().history).toBe(history)
    drag.commit()
    drag.commit()
    drag.preview({ x: 2, y: 0, z: 0 })
    expect(orbit.enabled).toBe(true)
    expect(state().selection).toEqual({ type: 'unit', unitId: unit.id })
    expect(state().history.undoStack).toHaveLength(history.undoStack.length + 1)
    expect(state().project.units[0].position.x).toBe(1243)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('cancels a local part preview, preserving its exact initial geometry and history', () => {
    const unit = selectCabinet()
    const part = unit.parts.find(({ role }) => role === 'shelf-1')!
    state().selectPart(part.id, unit.id)
    const before = state().project
    const history = state().history
    const orbit = { enabled: true }
    const drag = beginMoveDrag(selectedTarget(), 'YZ', orbit)
    drag.preview({ x: 2, y: 0.48, z: -0.548 })
    const moved = state().project.units[0].parts.find(({ id }) => id === part.id)!
    expect(moved.localPosition).toEqual({ x: 0, y: 489, z: -41 })
    expect(moved.dimensions).toBe(part.dimensions)
    expect(state().project.units[0].position).toEqual(unit.position)
    drag.cancel()
    drag.preview({ x: 1, y: 1, z: 1 })
    drag.commit()
    expect(state().project).toBe(before)
    expect(state().history).toBe(history)
    expect(orbit.enabled).toBe(true)
  })

  it('publishes a preview only when the pointer crosses into another snap step', () => {
    selectCabinet()
    const before = state().project
    const drag = beginMoveDrag(selectedTarget(), 'X', { enabled: true })
    const initial = state()
    expect(drag.preview({ x: 1.222, y: 0.44, z: -0.507 })).toEqual({ x: 1.223, y: 0.44, z: -0.507 })
    const firstStep = state()
    expect(drag.preview({ x: 1.226, y: 0.44, z: -0.507 })).toEqual({ x: 1.223, y: 0.44, z: -0.507 })
    expect(state()).toBe(firstStep)
    drag.preview({ x: 1.206, y: 0.44, z: -0.507 })
    expect(state().project).toBe(before)
    const backAtStart = state()
    expect(drag.preview({ x: 1.199, y: 0.44, z: -0.507 })).toEqual({ x: 1.203, y: 0.44, z: -0.507 })
    expect(state()).toBe(backAtStart)
    drag.commit()
    expect(state().history).toBe(initial.history)
  })

  it('releases OrbitControls when another preview supersedes the gesture', () => {
    selectCabinet()
    const orbit = { enabled: true }
    const drag = beginMoveDrag(selectedTarget(), 'X', orbit)
    drag.preview({ x: 1.25, y: 0, z: 0 })
    const token = state().beginPreview()
    const replacement = state().preview
    expect(orbit.enabled).toBe(true)
    drag.preview({ x: 1.8, y: 0, z: 0 })
    drag.cancel()
    expect(state().preview).toBe(replacement)
    expect(state().project.units[0].position.x).toBe(1203)
    state().cancelPreview(token)
  })

  it('uses pointer displacement from the visible proxy when a previous draft is discarded', () => {
    const unit = selectCabinet()
    const committed = selectedTarget()
    const token = state().beginPreview()
    state().moveUnit(unit.id, { x: 1353, y: -10, z: -507 }, token)
    const draft = selectedTarget()
    const drag = beginMoveDrag(committed, 'X', { enabled: true }, { proxyStart: draft.origin })
    drag.preview({ x: 1.379, y: 0.44, z: -0.507 })
    expect(state().project.units[0].position.x).toBe(1233)
    drag.commit()
  })

  it.each([true, false])('restores the original enabled state (%s) after a rejected frame', (enabled) => {
    selectCabinet()
    const before = state().project
    const orbit = { enabled }
    const drag = beginMoveDrag(selectedTarget(), 'X', orbit)
    drag.preview({ x: 1.25, y: 0, z: 0 })
    drag.preview({ x: Infinity, y: 0, z: 0 })
    expect(state().preview).toBeNull()
    expect(state().project).toBe(before)
    expect(orbit.enabled).toBe(enabled)
  })
})
