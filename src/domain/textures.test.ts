import { beforeEach, describe, expect, it } from 'vitest'
import { isProjectV2 } from './migrateProject'
import { createCustomTemplateSnapshot, instantiateCustomTemplate } from '../templates/customTemplates'
import { useEditorStore } from '../editor/store'

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg=='
const texture = { kind: 'custom' as const, id: 'grain-1', tileMm: 300, rotationDeg: 90 as const, dataUrl: image }

describe('part textures', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('updates a selected part and restores texture through undo and redo', () => {
    useEditorStore.getState().addBoard()
    const before = useEditorStore.getState().project
    useEditorStore.getState().setSelectedTexture(texture)
    expect(useEditorStore.getState().project.looseParts[0].material.texture).toEqual(texture)
    useEditorStore.getState().undo()
    expect(useEditorStore.getState().project).toEqual(before)
    useEditorStore.getState().redo()
    expect(useEditorStore.getState().project.looseParts[0].material.texture).toEqual(texture)
  })

  it('keeps a custom image when a unit is saved and reused as a template', () => {
    useEditorStore.getState().addUnit('cabinet')
    const unit = useEditorStore.getState().project.units[0]
    const edited = { ...unit, parts: unit.parts.map((part, index) => index === 0
      ? { ...part, material: { ...part.material, texture } } : part) }
    const snapshot = createCustomTemplateSnapshot('Текстурна шафа', edited)
    const restored = instantiateCustomTemplate({ version: 2, name: 'Other', units: [], looseParts: [] }, snapshot)
    expect(restored.units[0].parts[0].material.texture).toEqual(texture)
    expect(snapshot.parts[0].material.texture).toEqual(texture)
  })

  it('rejects invalid texture metadata', () => {
    useEditorStore.getState().addBoard()
    const project = structuredClone(useEditorStore.getState().project)
    project.looseParts[0].material.texture = { kind: 'builtin', id: 'oak-grain', tileMm: -1 }
    expect(isProjectV2(project)).toBe(false)
    project.looseParts[0].material.texture = { kind: 'builtin', id: 'oak-grain', tileMm: 300, rotationDeg: 45 }
    expect(isProjectV2(project)).toBe(false)
  })

  it('keeps the surface texture when the board material changes', () => {
    useEditorStore.getState().addBoard()
    useEditorStore.getState().setSelectedTexture(texture)
    useEditorStore.getState().setSelectedMaterial('plywood-18')
    expect(useEditorStore.getState().project.looseParts[0].material.texture).toEqual(texture)
  })

  it('ignores a finished upload when the selection has changed', () => {
    useEditorStore.getState().addBoard()
    const original = useEditorStore.getState().project.looseParts[0].id
    useEditorStore.getState().addBoard()
    useEditorStore.getState().setSelectedTexture(texture, original)
    expect(useEditorStore.getState().project.looseParts.every((part) => !part.material.texture)).toBe(true)
  })
})
