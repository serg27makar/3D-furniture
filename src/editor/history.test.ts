import { beforeEach, describe, expect, it } from 'vitest'
import { getFinishedPartBounds } from '../domain/edgeBanding'
import { at, board, pickPart, pickUnit, project, unit } from '../test/placementFixtures'
import { useEditorStore } from './store'

const state = useEditorStore.getState

function addCabinet() {
  state().addUnit('cabinet')
  return state().project.units[0]
}

describe('editor history', () => {
  beforeEach(() => state().newProject())

  it('records one exact correction of a released unit without editing its parts', () => {
    const child = board('child', at(25, 0, 0), 100, 100, 100)
    const sibling = board('sibling', at(25, 100, 0), 100, 100, 100)
    const owner = unit('owner', at(1000, 200, -800), [child, sibling])
    const stop = board('stop', at(1153, 200, -800), 100, 80, 100)
    state().replaceProject(project([stop], [owner]))
    state().selectUnit(owner.id)
    const token = state().beginPreview('move')
    state().moveUnit(owner.id, at(1080, 200, -800), token)
    state().commitPreview(token)
    const before = state().project
    const warning = state().collisionSelections[0]
    expect(warning).toEqual(pickUnit(owner.id))

    expect(state().correctCollision).toBeTypeOf('function')
    expect(state().correctCollision(warning)).toMatchObject({ kind: 'safe' })

    const after = state().project
    expect(after.units[0].position).toEqual(at(1028, 200, -800))
    expect(after.units[0].parts).toBe(before.units[0].parts)
    expect(after.looseParts).toBe(before.looseParts)
    expect(state().collisionSelections).toEqual([])
    expect(state().history.undoStack).toHaveLength(2)
    state().undo()
    expect(state().project).toBe(before)
    expect(state().collisionSelections).toEqual([warning])
    state().redo()
    expect(state().project).toBe(after)
    expect(state().collisionSelections).toEqual([])
  })

  it('coalesces multiple move frames into one exact undo and redo entry', () => {
    const cabinet = addCabinet()
    const before = state().project
    const token = state().beginPreview()
    state().moveUnit(cabinet.id, { x: 10, y: 0, z: 0 }, token)
    state().moveUnit(cabinet.id, { x: 20.125, y: -10, z: -30 }, token)
    expect(state().project.units[0].position).toEqual({ x: 20.125, y: -10, z: -30 })
    state().commitPreview(token)
    const after = state().project

    state().undo()
    expect(state().project).toBe(before)
    state().undo()
    expect(state().project.units).toEqual([])
    state().redo()
    expect(state().project).toBe(before)
    state().redo()
    expect(state().project).toBe(after)
    expect(state().selection).toEqual({ type: 'unit', unitId: cabinet.id })
  })

  it('registers an overlap on a return-to-start release without writing history', () => {
    const moving = board('moving', at(218, 450, 0), 200, 60, 200)
    const target = board('target', at(303, 450, 0), 100, 100, 200)
    const selection = pickPart(moving.id)
    state().replaceProject(project([moving, target]))
    state().selectPart(moving.id)
    const { project: before, history } = state()

    const click = state().beginPreview('move')
    expect(state().movePart(selection, moving.localPosition, click)).toBe(true)
    state().commitPreview(click)
    expect(state().collisionSelections).toEqual([])

    const drag = state().beginPreview('move')
    expect(state().movePart(selection, at(118, 450, 0), drag)).toBe(true)
    expect(state().project).not.toBe(before)
    expect(state().movePart(selection, moving.localPosition, drag)).toBe(true)
    expect(state().project).toBe(before)
    state().commitPreview(drag)

    expect(state().collisionSelections).toEqual([selection])
    expect(state().history).toBe(history)
  })

  it('can cancel a part move without adding an undo entry', () => {
    const cabinet = addCabinet()
    const shelf = cabinet.parts.find((part) => part.role === 'shelf-1')!
    const selection = { type: 'part', unitId: cabinet.id, partId: shelf.id } as const
    state().selectPart(shelf.id, cabinet.id)
    const before = state().project
    const token = state().beginPreview()
    state().movePart(selection, { x: 0, y: 510, z: 9 }, token)
    expect(state().project.units[0].parts.find((part) => part.id === shelf.id)?.localPosition.y).toBe(510)
    state().cancelPreview(token)

    expect(state().project).toBe(before)
    expect(state().selection).toEqual(selection)
    state().undo()
    expect(state().project.units).toEqual([])
  })

  it('evaluates face drag deltas from the drag start and restores exact geometry', () => {
    const cabinet = addCabinet()
    const shelf = cabinet.parts.find((part) => part.role === 'shelf-1')!
    const selection = { type: 'part', unitId: cabinet.id, partId: shelf.id } as const
    const face = { axis: 'x', side: 'min' } as const
    const before = state().project

    const token = state().beginPreview()
    state().resizePartFace(selection, face, -10, token)
    state().resizePartFace(selection, face, -25.5, token)
    state().commitPreview(token)
    const after = state().project
    expect(after.units[0].parts.find((part) => part.id === shelf.id)).toMatchObject({
      dimensions: { width: 789.5, height: 18, depth: 402 },
      localPosition: { x: -12.75, y: 459, z: 9 },
    })

    state().undo()
    expect(state().project).toBe(before)
    state().redo()
    expect(state().project).toBe(after)
  })

  it('commits an ordinary material edit independently and ignores later frames from the interrupted resize', () => {
    const cabinet = addCabinet()
    const shelf = cabinet.parts.find((part) => part.role === 'shelf-1')!
    const selection = { type: 'part', unitId: cabinet.id, partId: shelf.id } as const
    const face = { axis: 'x', side: 'max' } as const
    state().selectPart(shelf.id, cabinet.id)
    const before = state().project
    const token = state().beginPreview()
    state().resizePartFace(selection, face, 30, token)
    expect(state().project.units[0].parts.at(-1)?.dimensions.width).toBe(794)

    state().setSelectedMaterial('plywood-18')
    const edited = state().project
    expect(edited.units[0].parts.at(-1)).toMatchObject({ dimensions: { width: 764 }, material: { id: 'plywood-18' } })
    expect(state().preview).toBeNull()
    state().resizePartFace(selection, face, 40, token)
    state().commitPreview(token)
    expect(state().project).toBe(edited)
    state().undo()
    expect(state().project).toBe(before)
  })

  it.each(['cancel', 'commit', 'replace'] as const)('ignores late frames after %s even when the unit ID is reused', (end) => {
    const cabinet = addCabinet()
    const token = state().beginPreview()
    state().moveUnit(cabinet.id, { x: 50, y: 0, z: 0 }, token)
    if (end === 'cancel') state().cancelPreview(token)
    else if (end === 'commit') state().commitPreview(token)
    else {
      const current = state().project
      state().replaceProject({ ...current, name: 'Replacement', units: [cabinet] })
    }
    const afterEnd = state()

    state().moveUnit(cabinet.id, { x: 100, y: 0, z: 0 }, token)
    state().commitPreview(token)
    state().cancelPreview(token)

    expect(state()).toBe(afterEnd)
  })

  it('commits a baseline-relative unit face resize and its anchored position together', () => {
    const cabinet = addCabinet()
    const before = state().project
    const token = state().beginPreview()
    const face = { axis: 'x', side: 'max' } as const
    state().resizeUnitFace(cabinet.id, face, 50, token)
    state().resizeUnitFace(cabinet.id, face, 100, token)
    state().commitPreview(token)
    const after = state().project

    expect(after.units[0]).toMatchObject({ params: { width: 900, panelThickness: 18 }, position: { x: 50 } })
    expect(after.units[0].parts.find((part) => part.role === 'top')?.dimensions.width).toBe(900)
    state().undo()
    expect(state().project).toBe(before)
    state().redo()
    expect(state().project).toBe(after)
  })

  it('moves the actual face of an edited cabinet in repeated preview frames and commits one resize', () => {
    const cabinet = addCabinet()
    const original = state().project
    const left = cabinet.parts.find((part) => part.role === 'left')!
    state().movePart({ type: 'part', unitId: cabinet.id, partId: left.id }, { ...left.localPosition, x: 500 })
    const before = state().project
    const token = state().beginPreview()
    const face = { axis: 'x', side: 'max' } as const
    const worldX = () => {
      const unit = state().project.units[0]
      const bounds = unit.parts.map(getFinishedPartBounds)
      return [
        Math.min(...bounds.map((part) => part.min.x)) + unit.position.x,
        Math.max(...bounds.map((part) => part.max.x)) + unit.position.x,
      ]
    }

    state().resizeUnitFace(cabinet.id, face, 50, token)
    expect(worldX()[0]).toBeCloseTo(-400, 9)
    expect(worldX()[1]).toBeCloseTo(559, 9)
    state().resizeUnitFace(cabinet.id, face, 100, token)
    expect(worldX()[0]).toBeCloseTo(-400, 9)
    expect(worldX()[1]).toBeCloseTo(609, 9)
    state().commitPreview(token)
    const after = state().project

    state().undo()
    expect(state().project).toBe(before)
    state().undo()
    expect(state().project).toBe(original)
    state().redo()
    state().redo()
    expect(state().project).toBe(after)
    expect(worldX()[1]).toBeCloseTo(609, 9)
  })

  it('preserves redo when a drag returns to its start or a resize is rejected', () => {
    const cabinet = addCabinet()
    const start = state().project
    state().resizeUnit(cabinet.id, { width: 950 })
    const resized = state().project
    state().undo()

    const token = state().beginPreview()
    state().moveUnit(cabinet.id, { x: 20, y: 0, z: 0 }, token)
    state().moveUnit(cabinet.id, cabinet.position, token)
    state().commitPreview(token)
    state().resizeUnit(cabinet.id, { width: 20 })
    expect(state().error).toBeTruthy()
    expect(state().project).toBe(start)
    state().redo()

    expect(state().project).toBe(resized)
  })

  it('clears redo when a different change commits after undo', () => {
    const cabinet = addCabinet()
    state().moveUnit(cabinet.id, { x: 40, y: 0, z: 0 })
    state().undo()

    const token = state().beginPreview()
    state().moveUnit(cabinet.id, { x: 60, y: 0, z: 0 }, token)
    state().commitPreview(token)
    const alternate = state().project
    state().redo()

    expect(alternate.units[0].position.x).toBe(60)
    expect(state().project).toBe(alternate)
  })

  it('keeps only the latest 100 committed document changes', () => {
    const { id } = addCabinet()
    for (let x = 1; x <= 101; x += 1) state().moveUnit(id, { x, y: 0, z: 0 })
    for (let attempt = 0; attempt < 110; attempt += 1) state().undo()
    expect(state().project.units[0].position.x).toBe(1)

    for (let attempt = 0; attempt < 110; attempt += 1) state().redo()
    expect(state().project.units[0].position.x).toBe(101)
  })

  it('supports undo and redo for structural edits and restores their selections', () => {
    const cabinet = addCabinet()
    state().addShelf()
    const added = state().project
    const shelfSelection = state().selection

    state().deleteSelected()
    const removed = state().project
    state().undo()
    expect(state().project).toBe(added)
    expect(state().selection).toEqual(shelfSelection)
    state().undo()
    expect(state().project.units[0]).toBe(cabinet)
    state().redo()
    state().redo()
    expect(state().project).toBe(removed)
    expect(state().selection).toBeNull()
  })

  it('discards an active preview before applying an unrelated document change', () => {
    const cabinet = addCabinet()
    const before = state().project
    const token = state().beginPreview()
    state().moveUnit(cabinet.id, { x: 50, y: 0, z: 0 }, token)
    state().addBoard()
    state().commitPreview(token)

    expect(state().project.units[0]).toBe(cabinet)
    expect(state().project.looseParts).toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
  })

  it.each(['newProject', 'replaceProject'] as const)('clears preview and history on %s', (action) => {
    const cabinet = addCabinet()
    const token = state().beginPreview()
    state().moveUnit(cabinet.id, { x: 50, y: 0, z: 0 }, token)
    if (action === 'newProject') state().newProject()
    else state().replaceProject({ version: 2, name: 'Imported', units: [], looseParts: [] })
    const switched = state().project
    state().cancelPreview(token)
    state().undo()
    state().redo()

    expect(state().project).toBe(switched)
    expect(state().project.units).toEqual([])
  })
})
