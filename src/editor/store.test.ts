import { beforeEach, describe, expect, it } from 'vitest'
import { createCabinetTemplate } from '../domain/templates/cabinet'
import { getCabinetOpenings } from '../domain/templates/cabinetFacades'
import { analyzePlacement } from '../geometry/relations'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import { createCustomTemplateSnapshot } from '../templates/customTemplates'
import { useEditorStore } from './store'

describe('editor store edge cases', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it.each(['seat-cushion-corner', 'back-cushion-right', 'end-left'])(
    'duplicates the selected bench part %s as independent custom geometry',
    (role) => {
      const store = useEditorStore.getState()
      store.addUnit('corner-bench')
      const [bench] = useEditorStore.getState().project.units
      const sourceId = bench.parts.find((part) => part.role === role)!.id
      store.selectPart(sourceId, bench.id)
      store.updateSelected({ edgeBanding: { sides: ['maxU'], thickness: 2, includedInFinishedSize: true } })
      const before = useEditorStore.getState()
      const source = before.project.units[0].parts.find(({ id }) => id === sourceId)!

      store.duplicateSelectedPart()
      const after = useEditorStore.getState()
      const copy = after.project.units[0].parts.at(-1)!
      expect(copy.id).not.toBe(source.id)
      expect(copy.role).toMatch(/^custom-/)
      expect(copy.name).not.toBe(source.name)
      expect(new Set(after.project.units[0].parts.map(({ role }) => role)).size).toBe(bench.parts.length + 1)
      expect(copy).toEqual({ ...source, id: copy.id, role: copy.role, name: copy.name })
      expect(copy.material).not.toBe(source.material)
      expect(copy.localPosition).not.toBe(source.localPosition)
      expect(copy.dimensions).not.toBe(source.dimensions)
      expect(copy.edgeBanding).not.toBe(source.edgeBanding)
      expect(copy.edgeBanding.sides).not.toBe(source.edgeBanding.sides)
      expect(after.selection).toEqual({ type: 'part', unitId: bench.id, partId: copy.id })

      store.undo()
      expect(useEditorStore.getState()).toMatchObject({ project: before.project, selection: before.selection })
      store.redo()
      expect(useEditorStore.getState()).toMatchObject({ project: after.project, selection: after.selection })
      store.resizeUnit(bench.id, { rightLength: 1500 })
      const resized = useEditorStore.getState().project
      expect(resized.units[0].params.rightLength).toBe(1500)
      expect(resized.units[0].parts.find(({ id }) => id === copy.id)).toEqual(copy)
      expect(parseProjectV2(serializeProject(resized))).toEqual({ ok: true, project: resized })
    },
  )

  it('gives multiple copies of the same loose board unique identities and names', () => {
    const store = useEditorStore.getState()
    store.addBoard()
    const [source] = useEditorStore.getState().project.looseParts

    store.duplicateSelectedPart()
    store.selectPart(source.id)
    store.duplicateSelectedPart()

    const { project, selection } = useEditorStore.getState()
    const [original, first, second] = project.looseParts
    expect(original).toBe(source)
    expect(first).toEqual({ ...source, id: first.id, name: 'Дошка (копія)', role: first.role })
    expect(second).toEqual({ ...source, id: second.id, name: 'Дошка (копія) 2', role: second.role })
    expect(new Set(project.looseParts.map(({ id }) => id)).size).toBe(3)
    expect(new Set(project.looseParts.map(({ role }) => role)).size).toBe(3)
    expect(selection).toEqual({ type: 'part', partId: second.id })
  })

  it.each([
    { role: 'seat-cushion-corner', dimension: 'height', thickness: 76 },
    { role: 'back-cushion-left', dimension: 'width', thickness: 72 },
  ] as const)('restores light fabric at the physical thickness of $role after reopening', ({ role, dimension, thickness }) => {
    const store = useEditorStore.getState()
    store.addUnit('corner-bench')
    const [bench] = useEditorStore.getState().project.units
    const part = bench.parts.find((part) => part.role === role)!
    store.selectPart(part.id, bench.id)
    store.updateSelected({ dimensions: { ...part.dimensions, [dimension]: thickness } })
    store.setSelectedMaterial('plywood-18')
    const saved = parseProjectV2(serializeProject(useEditorStore.getState().project))
    if (!saved.ok) throw new Error(saved.message)
    store.replaceProject(saved.project)
    store.selectPart(part.id, bench.id)

    store.setSelectedMaterial('fabric-light')

    const { project, error } = useEditorStore.getState()
    expect(error).toBeNull()
    expect(project.units[0].parts.find(({ id }) => id === part.id)).toMatchObject({
      material: { id: 'fabric-light', name: 'Світла тканина', thickness },
      dimensions: { [dimension]: thickness },
    })
  })

  it('keeps the last committed project when a physical cushion cannot fit above the leg clearance', () => {
    const store = useEditorStore.getState()
    store.addUnit('corner-bench')
    const [bench] = useEditorStore.getState().project.units
    const cushion = bench.parts.find(({ role }) => role === 'seat-cushion-corner')!
    store.selectPart(cushion.id, bench.id)
    store.updateSelected({ dimensions: { ...cushion.dimensions, height: 280 } })
    const before = useEditorStore.getState()

    store.resizeUnit(bench.id, { seatHeight: 510 })

    expect(useEditorStore.getState()).toMatchObject({ project: before.project, history: before.history })
    expect(useEditorStore.getState().error).toMatch(/товщин.*подушк/i)
  })

  it.each([2 ** 54, 1e20])('rejects a bench move to X=%s that cannot preserve its physical spans', (x) => {
    const store = useEditorStore.getState()
    store.addUnit('corner-bench')
    const before = useEditorStore.getState()
    const [bench] = before.project.units

    expect(store.moveUnit(bench.id, { x, y: 0, z: 0 })).toBe(false)
    expect(useEditorStore.getState()).toMatchObject({ project: before.project, history: before.history })
    expect(useEditorStore.getState().error).toMatch(/поза допустимим діапазоном/i)
  })

  it('rejects a part position that collapses a physical span through either move entry point', () => {
    const store = useEditorStore.getState()
    store.addBoard()
    const before = useEditorStore.getState()
    const [board] = before.project.looseParts
    const position = { ...board.localPosition, x: 1e20 }

    expect(store.movePart({ type: 'part', partId: board.id }, position)).toBe(false)
    store.updateSelected({ localPosition: position })
    expect(useEditorStore.getState()).toMatchObject({ project: before.project, history: before.history })
    expect(useEditorStore.getState().error).toMatch(/поза допустимим діапазоном/i)
  })

  it.each(['plywood-18', 'oak-board-18'])('keeps an explicit %s assignment at 18 mm after reopening and resizing a bench', (materialId) => {
    const store = useEditorStore.getState()
    store.addUnit('corner-bench')
    const [bench] = useEditorStore.getState().project.units
    const base = bench.parts.find(({ role }) => role === 'seat-base-right')!
    store.selectPart(base.id, bench.id)
    store.setSelectedMaterial(materialId)
    const reopened = parseProjectV2(serializeProject(useEditorStore.getState().project))
    if (!reopened.ok) throw new Error(reopened.message)
    store.replaceProject(reopened.project)

    store.resizeUnit(bench.id, { panelThickness: 20 })
    store.resizeUnit(bench.id, { rightLength: 1500 })
    store.resizeUnit(bench.id, { panelThickness: 22 })

    const { error, project } = useEditorStore.getState()
    expect(error).toBeNull()
    expect(project.units[0].parts.find(({ role }) => role === 'seat-base-right')).toMatchObject({
      dimensions: { width: 1000, height: 22 }, material: { id: materialId, thickness: 18 },
    })
    expect(project.units[0].parts.find(({ role }) => role === 'seat-base-left')).toMatchObject({
      dimensions: { height: 22 }, material: { id: 'oak-board-18', thickness: 22 },
    })
  })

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

  it('adds multiple shelves as one undoable edit and selects the last shelf', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [cabinet] = useEditorStore.getState().project.units
    const before = useEditorStore.getState().project

    store.addCabinetShelves(cabinet.id, 2)

    const after = useEditorStore.getState()
    const updated = after.project.units[0]
    expect(updated.parts.filter(({ kind }) => kind === 'shelf')).toHaveLength(3)
    expect(updated.parts.filter(({ role }) => /^shelf-/.test(role)).map(({ role }) => role)).toEqual(['shelf-1', 'shelf-2', 'shelf-3'])
    const lastShelf = updated.parts.find(({ role }) => role === 'shelf-3')!
    expect(after.selection).toEqual({ type: 'part', unitId: cabinet.id, partId: lastShelf.id })
    store.undo()
    expect(useEditorStore.getState().project).toEqual(before)
    store.redo()
    expect(useEditorStore.getState().project).toEqual(after.project)
  })

  it.each([0, 1.5, 11])('rejects invalid bulk shelf quantity %s without changing the project', (count) => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [cabinet] = useEditorStore.getState().project.units
    const before = useEditorStore.getState().project

    store.addCabinetShelves(cabinet.id, count)

    expect(useEditorStore.getState().project).toBe(before)
    expect(useEditorStore.getState().error).toMatch(/1 до 10/)
  })

  it('does not keep partial shelf insertion when the requested quantity does not fit', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet', { height: 108, shelfCount: 3 })
    const [cabinet] = useEditorStore.getState().project.units
    const before = useEditorStore.getState().project

    store.addCabinetShelves(cabinet.id, 2)

    expect(useEditorStore.getState().project).toBe(before)
    expect(useEditorStore.getState().error).toMatch(/Недостатньо місця/i)
  })

  it('reports an error instead of throwing when edited sides cannot accept a shelf', () => {
    useEditorStore.getState().loadCabinet()
    const [cabinet] = useEditorStore.getState().project.units
    useEditorStore.getState().selectPart(cabinet.parts.find((part) => part.role === 'left')!.id, cabinet.id)
    useEditorStore.getState().updateSelected({ localPosition: { x: -391, y: 450, z: 500 } })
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
    store.selectUnit(cabinet.id)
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
    store.selectUnit(cabinet.id)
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

  it('adds one shelf to the selected custom snapshot using its finished opening', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [source] = useEditorStore.getState().project.units
    const edited = structuredClone(source)
    const left = edited.parts.find(({ role }) => role === 'left')!
    const right = edited.parts.find(({ role }) => role === 'right')!
    left.localPosition = { x: -370, y: 450, z: 10 }
    left.dimensions = { width: 30, height: 864, depth: 400 }
    left.edgeBanding = { sides: ['minV'], thickness: 15, includedInFinishedSize: false }
    right.localPosition = { x: 390, y: 450, z: -20 }
    right.dimensions = { width: 26, height: 864, depth: 360 }
    const template = createCustomTemplateSnapshot('Майстерня', edited)
    store.addCustomTemplate(template)
    const before = useEditorStore.getState()
    const custom = before.project.units[1]

    store.addShelf()

    const after = useEditorStore.getState()
    const [original, changed] = after.project.units
    expect(original).toBe(source)
    expect(changed.parts.slice(0, -1)).toEqual(custom.parts)
    expect(changed.params).toBe(custom.params)
    const shelf = changed.parts.at(-1)!
    // The shallower shelf clears the plinth, so the lower slot begins at the bottom panel.
    expect(shelf).toMatchObject({
      role: 'shelf-2', kind: 'shelf', thicknessAxis: 'y',
      localPosition: { x: 11, y: 234, z: -16 }, dimensions: { width: 732, height: 30, depth: 352 },
    })
    expect(after.selection).toEqual({ type: 'part', unitId: custom.id, partId: shelf.id })
    expect(analyzePlacement(after.project, after.selection).some(({ relation }) => relation.kind === 'interference')).toBe(false)
    expect(after.history.undoStack).toHaveLength(before.history.undoStack.length + 1)
    store.undo()
    expect(useEditorStore.getState().project).toBe(before.project)
    expect(useEditorStore.getState().selection).toEqual(before.selection)
    store.redo()
    expect(useEditorStore.getState().project).toBe(after.project)
    expect(useEditorStore.getState().selection).toEqual(after.selection)
    store.addCustomTemplate(template)
    expect(useEditorStore.getState().project.units[2].parts).toHaveLength(custom.parts.length)
  })

  it('adds a shelf through a selected child in a custom-only project', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [source] = useEditorStore.getState().project.units
    const template = createCustomTemplateSnapshot('Майстерня', source)
    store.newProject()
    store.addCustomTemplate(template)
    const [custom] = useEditorStore.getState().project.units
    store.selectPart(custom.parts[0].id, custom.id)

    store.addShelf()

    const after = useEditorStore.getState()
    expect(after.project.units[0].parts).toHaveLength(8)
    expect(after.selection?.unitId).toBe(custom.id)
    expect(after.error).toBeNull()
  })

  it.each(['unit', 'loose part'] as const)('preserves the project when the selected %s cannot host a shelf', (selected) => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [source] = useEditorStore.getState().project.units
    if (selected === 'unit') {
      store.addCustomTemplate(createCustomTemplateSnapshot('Майстерня', {
        ...source, parts: source.parts.filter(({ role }) => role !== 'right'),
      }))
    } else store.addBoard()
    const before = useEditorStore.getState()

    store.addShelf()

    const after = useEditorStore.getState()
    expect(after.project).toBe(before.project)
    expect(after.selection).toBe(before.selection)
    expect(after.history).toBe(before.history)
    expect(after.documentRevision).toBe(before.documentRevision)
    expect(after.error).toMatch(selected === 'unit' ? /Майстерня.*боковин/i : /окрем.*детал/i)
  })

  it('uses the latest built-in cabinet when the selection is empty', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    store.addUnit('cabinet')
    const [first, latest] = useEditorStore.getState().project.units
    store.addCustomTemplate(createCustomTemplateSnapshot('Майстерня', first))
    store.selectUnit(null)
    const [, , custom] = useEditorStore.getState().project.units

    store.addShelf()

    const after = useEditorStore.getState()
    expect(after.project.units[0]).toBe(first)
    expect(after.project.units[1].parts).toHaveLength(8)
    expect(after.project.units[2]).toBe(custom)
    expect(after.selection?.unitId).toBe(latest.id)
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

  it('adds, removes, undoes and redoes a drawer facade without changing another cabinet', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    store.addUnit('cabinet')
    const [cabinet, otherCabinet] = useEditorStore.getState().project.units
    const otherParts = otherCabinet.parts
    const [opening] = getCabinetOpenings(cabinet)
    store.selectUnit(cabinet.id)

    store.addCabinetFacade('drawer-stack', opening, 2)
    const withFacade = useEditorStore.getState().project.units[0]
    const module = withFacade.facadeModules?.[0]
    expect(module).toMatchObject({ kind: 'drawer-stack', count: 2, opening })
    expect(withFacade.parts.filter(({ role }) => role.startsWith(`facade-${module!.id}-`))).toHaveLength(10)
    expect(new Set(withFacade.parts.map(({ id }) => id)).size).toBe(withFacade.parts.length)
    const savedProject = useEditorStore.getState().project
    expect(parseProjectV2(serializeProject(savedProject))).toEqual({ ok: true, project: savedProject })

    store.undo()
    expect(useEditorStore.getState().project.units[0].facadeModules ?? []).toEqual([])
    store.redo()
    expect(useEditorStore.getState().project.units[0]).toEqual(withFacade)

    store.removeCabinetFacade(cabinet.id, module!.id)
    expect(useEditorStore.getState().project.units[0].facadeModules ?? []).toEqual([])
    expect(useEditorStore.getState().project.units[0].parts.some(({ role }) => role.startsWith(`facade-${module!.id}-`))).toBe(false)
    expect(useEditorStore.getState().project.units[1].parts).toBe(otherParts)
    store.undo()
    expect(useEditorStore.getState().project.units[0]).toEqual(withFacade)
  })
})
