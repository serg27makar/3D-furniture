import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCustomTemplateSnapshot } from '../templates/customTemplates'
import type { CustomTemplateRepository } from '../templates/CustomTemplateRepository'
import { useEditorStore } from './store'

describe('custom template editor commands', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('snapshots the latest committed version of the specified unit without making a history entry', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const unit = useEditorStore.getState().project.units[0]
    store.resizeUnit(unit.id, { width: 910 })
    const before = useEditorStore.getState()
    const token = store.beginPreview('resize')
    store.resizeUnit(unit.id, { width: 1020 }, token)
    const repository: CustomTemplateRepository = {
      saveSnapshot: vi.fn(async (name, current) => createCustomTemplateSnapshot(name, current)),
      list: vi.fn(), rename: vi.fn(), delete: vi.fn(),
    }
    const saved = await store.saveUnitAsTemplate(unit.id, 'Комод', repository)
    expect(saved.params.width).toBe(910)
    expect(saved.parts.find(({ role }) => role === 'top')?.dimensions.width).toBe(910)
    expect(repository.saveSnapshot).toHaveBeenCalledOnce()
    expect(useEditorStore.getState().history).toBe(before.history)
    expect(useEditorStore.getState().preview?.token).toBe(token)
  })

  it('places a fresh unit and records precisely one undo entry with selection', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const before = useEditorStore.getState()
    const [source] = before.project.units
    const template = createCustomTemplateSnapshot('Комод', source)
    store.addCustomTemplate(template)
    const after = useEditorStore.getState()
    const [, instance] = after.project.units
    expect(instance.position).not.toEqual(source.position)
    expect(instance.id).not.toBe(source.id)
    expect(after.history.undoStack).toHaveLength(before.history.undoStack.length + 1)
    expect(after.selection).toEqual({ type: 'unit', unitId: instance.id })
    store.undo()
    expect(useEditorStore.getState().project).toBe(before.project)
    expect(useEditorStore.getState().selection).toEqual(before.selection)
    store.redo()
    expect(useEditorStore.getState().project).toBe(after.project)
    expect(useEditorStore.getState().selection).toEqual(after.selection)
  })

  it('allocates independent duplicate entity IDs for the same catalog template across projects', () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const [source] = useEditorStore.getState().project.units
    const template = createCustomTemplateSnapshot('Комод', source)
    const duplicateInNewProject = () => {
      store.newProject()
      store.addCustomTemplate(template)
      const [instance] = useEditorStore.getState().project.units
      store.duplicateUnit(instance.id)
      const [, duplicate] = useEditorStore.getState().project.units
      expect(duplicate.templateId).toBe(template.id)
      return [duplicate.id, ...duplicate.parts.map(({ id }) => id)]
    }

    const firstIds = duplicateInNewProject()
    const secondIds = duplicateInNewProject()

    expect(new Set([template.id, ...firstIds, ...secondIds]).size).toBe(1 + firstIds.length + secondIds.length)
  })
})
