import { beforeEach, describe, expect, it } from 'vitest'
import { createCabinetTemplate } from '../domain/templates/cabinet'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import { useEditorStore } from './store'

describe('editor store edge cases', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('keeps shelf IDs unique after delete and add', () => {
    const store = useEditorStore.getState()
    store.loadCabinet()
    useEditorStore.getState().addShelf()
    const [cabinet] = useEditorStore.getState().project.units
    useEditorStore.getState().selectPart(cabinet.parts.find((part) => part.role === 'shelf-1')!.id, cabinet.id)
    useEditorStore.getState().deleteSelected()
    useEditorStore.getState().addShelf()
    const ids = useEditorStore.getState().project.units[0].parts.map((part) => part.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('reports an error instead of throwing when edited sides cannot accept a shelf', () => {
    useEditorStore.getState().loadCabinet()
    const [cabinet] = useEditorStore.getState().project.units
    useEditorStore.getState().selectPart(cabinet.parts.find((part) => part.role === 'left')!.id, cabinet.id)
    useEditorStore.getState().updateSelected({ dimensions: { width: 18, height: 864, depth: 10 } })
    expect(() => useEditorStore.getState().addShelf()).not.toThrow()
    expect(useEditorStore.getState().error).toMatch(/полиц/i)
  })

  it('adds a non-overlapping 18 mm shelf to an untouched 180 mm cabinet', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { height: 180 })
    const [before] = useEditorStore.getState().project.units

    store.addShelf()

    const after = useEditorStore.getState()
    const [cabinet] = after.project.units
    const added = cabinet.parts.at(-1)!
    expect(cabinet.parts.slice(0, -1)).toEqual(before.parts)
    expect(added).toMatchObject({ kind: 'shelf', thicknessAxis: 'y', dimensions: { height: 18 } })
    const minY = added.localPosition.y - 9
    const maxY = added.localPosition.y + 9
    // Hand-checked occupied spans for the generated bottom, plinth, shelf, and top.
    expect(minY >= 36 && maxY <= 162).toBe(true)
    expect(maxY <= 90 || minY >= 108).toBe(true)
    expect(after.selection).toEqual({ type: 'part', unitId: cabinet.id, partId: added.id })
    expect(after.error).toBeNull()
  })

  it('uses the other 180 mm cabinet slot when a loose board blocks the lower slot in world space', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { height: 180 })
    const [cabinet] = useEditorStore.getState().project.units
    store.moveUnit(cabinet.id, { x: 1200, y: 50, z: -600 })
    store.addBoard()
    store.updateSelected({
      localPosition: { x: 1200, y: 113, z: -600 },
      dimensions: { width: 100, height: 10, depth: 100 },
    })
    const before = useEditorStore.getState().project

    store.addShelf()

    const after = useEditorStore.getState()
    expect(after.project.units[0].parts.at(-1)).toMatchObject({ role: 'shelf-2', localPosition: { y: 135 } })
    expect(after.project.looseParts).toBe(before.looseParts)
    expect(after.error).toBeNull()
  })

  it('rejects shelf insertion when a loose board and another unit fill both slots without changing the draft', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { height: 180 })
    const project = useEditorStore.getState().project
    const [cabinet] = project.units
    const shelf = cabinet.parts.find((part) => part.role === 'shelf-1')!
    const blocker = {
      ...shelf,
      id: 'foreign-obstacle',
      dimensions: { width: 100, height: 20, depth: 100 },
      localPosition: { x: 100, y: 175, z: 100 },
    }
    store.replaceProject({
      ...project,
      units: [
        { ...cabinet, position: { x: 1200, y: 50, z: -600 } },
        { ...cabinet, id: 'custom-unit', templateId: 'custom', position: { x: 1100, y: 10, z: -700 }, parts: [blocker] },
      ],
    })
    store.addBoard()
    store.updateSelected({
      localPosition: { x: 1200, y: 113, z: -600 },
      dimensions: { width: 100, height: 20, depth: 100 },
    })
    const token = store.beginPreview()
    store.moveUnit(cabinet.id, { x: 1220, y: 50, z: -600 }, token)
    const before = useEditorStore.getState()

    store.addShelf()

    const after = useEditorStore.getState()
    expect(after.project).toBe(before.project)
    expect(after.selection).toBe(before.selection)
    expect(after.documentRevision).toBe(before.documentRevision)
    expect(after.history).toBe(before.history)
    expect(after.preview).toBe(before.preview)
    expect(after.error).toMatch(/Недостатньо місця/)
  })

  it('keeps project and selection when the shelf opening is full', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { height: 108, shelfCount: 3 })
    const before = useEditorStore.getState()

    store.addShelf()

    const after = useEditorStore.getState()
    expect(after.project).toBe(before.project)
    expect(after.selection).toBe(before.selection)
    expect(after.documentRevision).toBe(before.documentRevision)
    expect(after.error).toMatch(/Недостатньо місця/)
  })

  it('keeps the shelf between the top and bottom when side panels extend past them', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { height: 180 })
    const [cabinet] = useEditorStore.getState().project.units
    for (const side of cabinet.parts.filter(({ role }) => role === 'left' || role === 'right')) {
      store.selectPart(side.id, cabinet.id)
      store.updateSelected({ dimensions: { ...side.dimensions, height: 500 } })
    }

    store.addShelf()

    const added = useEditorStore.getState().project.units[0].parts.at(-1)!
    expect(added.role).toBe('shelf-2')
    expect(added.localPosition.y - 9).toBeGreaterThanOrEqual(36)
    expect(added.localPosition.y + 9).toBeLessThanOrEqual(162)
  })

  it('keeps imported intersections while finding space for an added shelf', () => {
    const store = useEditorStore.getState()
    const imported = createCabinetTemplate({ width: 800, height: 180, depth: 420, panelThickness: 18, shelfCount: 2 })
    imported.parts.find((part) => part.id === 'cabinet-shelf-1')!.position.y = 128
    imported.parts.find((part) => part.id === 'cabinet-shelf-2')!.position.y = 135
    store.replaceProject(imported)
    const [before] = useEditorStore.getState().project.units

    store.addShelf()

    const [cabinet] = useEditorStore.getState().project.units
    expect(cabinet.parts.slice(0, -1)).toEqual(before.parts)
    const added = cabinet.parts.at(-1)!
    expect(added.localPosition.y - 9).toBeGreaterThanOrEqual(36)
    expect(added.localPosition.y + 9).toBeLessThanOrEqual(119)
  })

  it('regenerates the whole cabinet with requested dimensions', () => {
    useEditorStore.getState().loadCabinet({ width: 1000, height: 750, depth: 500, panelThickness: 18, shelfCount: 2 })
    const [cabinet] = useEditorStore.getState().project.units
    const top = cabinet.parts.find((part) => part.role === 'top')!
    expect(top.dimensions).toEqual({ width: 1000, height: 18, depth: 500 })
    expect(cabinet.parts.filter((part) => part.kind === 'shelf')).toHaveLength(2)
  })

  it('keeps the document and selection intact after rejecting too many generated shelves', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const before = useEditorStore.getState()
    store.loadCabinet({ width: 800, height: 10000, depth: 420, panelThickness: 18, shelfCount: 101 })
    const after = useEditorStore.getState()
    expect(after.project).toBe(before.project)
    expect(after.selection).toBe(before.selection)
    expect(after.error).toMatch(/100/)
  })

  it('selects added and duplicated units and clears a selected child when its unit is removed', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [cabinet] = useEditorStore.getState().project.units
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: cabinet.id })

    store.duplicateUnit(cabinet.id)
    const duplicate = useEditorStore.getState().project.units[1]
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: duplicate.id })
    store.selectPart(duplicate.parts[0].id, duplicate.id)
    expect(useEditorStore.getState().selection).toEqual({ type: 'part', unitId: duplicate.id, partId: duplicate.parts[0].id })
    store.removeUnit(duplicate.id)
    expect(useEditorStore.getState().selection).toBeNull()
    expect(useEditorStore.getState().project.units).toEqual([cabinet])
  })

  it('selects a loose board without a unit ID and rejects mismatched part ownership', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [cabinet] = useEditorStore.getState().project.units
    store.addBoard()
    const [board] = useEditorStore.getState().project.looseParts
    expect(useEditorStore.getState().selection).toEqual({ type: 'part', partId: board.id })
    store.selectPart(board.id, cabinet.id)
    expect(useEditorStore.getState().selection).toBeNull()
    store.selectUnit(cabinet.id)
    expect(useEditorStore.getState().selection).toEqual({ type: 'unit', unitId: cabinet.id })
  })

  it('preserves the selected part identity when passed a full sibling part as a patch', () => {
    const store = useEditorStore.getState()
    store.loadCabinet()
    const [cabinet] = useEditorStore.getState().project.units
    const shelf = cabinet.parts.find((part) => part.role === 'shelf-1')!
    const left = cabinet.parts.find((part) => part.role === 'left')!

    store.updateSelected(left)

    const { project, selection } = useEditorStore.getState()
    expect(selection).toEqual({ type: 'part', unitId: cabinet.id, partId: shelf.id })
    expect(project.units[0].parts.find((part) => part.id === shelf.id)).toMatchObject({
      id: shelf.id,
      role: shelf.role,
      name: left.name,
      dimensions: left.dimensions,
    })
    expect(parseProjectV2(serializeProject(project))).toEqual({ ok: true, project })
  })

  it.each(['name', 'material'] as const)('rejects a selected part patch with an invalid %s', (field) => {
    const store = useEditorStore.getState()
    store.loadCabinet()
    const before = useEditorStore.getState()
    const shelf = before.project.units[0].parts.find((part) => part.role === 'shelf-1')!

    store.updateSelected(field === 'name' ? { name: ' ' } : { material: { ...shelf.material, thickness: 0 } })

    const { project, selection, error } = useEditorStore.getState()
    expect(project).toBe(before.project)
    expect(selection).toBe(before.selection)
    expect(error).toBeTruthy()
  })

  it('preserves selection across a valid resize and leaves geometry intact on an invalid resize', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [cabinet] = useEditorStore.getState().project.units
    store.moveUnit(cabinet.id, { x: 214.5, y: 0, z: -180 })
    store.resizeUnit(cabinet.id, { width: 950 })
    const resizedState = useEditorStore.getState()
    expect(resizedState.selection).toEqual({ type: 'unit', unitId: cabinet.id })
    expect(resizedState.project.units[0]).toMatchObject({ params: { width: 950 }, position: { x: 214.5, y: 0, z: -180 } })
    store.resizeUnit(cabinet.id, { width: 20 })
    expect(useEditorStore.getState().project).toBe(resizedState.project)
    expect(useEditorStore.getState().error).toBeTruthy()
  })

  it('opens a V1 cabinet and round-trips it with new units and loose parts as V2', () => {
    const store = useEditorStore.getState()
    const oldProject = createCabinetTemplate({ width: 800, height: 900, depth: 420, panelThickness: 18, shelfCount: 1 })
    const savedShelf = oldProject.parts.find((part) => part.id === 'cabinet-shelf-1')!
    savedShelf.position.y = 312
    store.replaceProject(oldProject)
    const [cabinet] = useEditorStore.getState().project.units
    expect(cabinet.parts.find((part) => part.role === 'shelf-1')?.localPosition.y).toBe(312)
    expect(useEditorStore.getState().selection).toBeNull()
    store.addUnit('cabinet')
    store.addBoard()
    const { project } = useEditorStore.getState()
    expect(project.units).toHaveLength(2)
    expect(project.looseParts).toHaveLength(1)
    expect(parseProjectV2(serializeProject(project))).toEqual({ ok: true, project })
  })
})
