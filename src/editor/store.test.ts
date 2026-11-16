import { beforeEach, describe, expect, it } from 'vitest'
import { createEmptyProject } from './factories'
import { useEditorStore } from './store'

describe('editor store edge cases', () => {
  beforeEach(() => useEditorStore.setState({ project: createEmptyProject(), selectedPartId: null, error: null }))

  it('keeps shelf IDs unique after delete and add', () => {
    const store = useEditorStore.getState()
    store.loadCabinet()
    useEditorStore.getState().addShelf()
    useEditorStore.getState().selectPart('cabinet-shelf-1')
    useEditorStore.getState().deleteSelected()
    useEditorStore.getState().addShelf()
    const ids = useEditorStore.getState().project.parts.map((part) => part.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('reports an error instead of throwing when edited sides cannot accept a shelf', () => {
    useEditorStore.getState().loadCabinet()
    useEditorStore.getState().selectPart('cabinet-left')
    useEditorStore.getState().updateSelected({ dimensions: { width: 18, height: 864, depth: 10 } })
    expect(() => useEditorStore.getState().addShelf()).not.toThrow()
    expect(useEditorStore.getState().error).toMatch(/полиц/i)
  })

  it('regenerates the whole cabinet with requested dimensions', () => {
    useEditorStore.getState().loadCabinet({ width: 1000, height: 750, depth: 500, panelThickness: 18, shelfCount: 2 })
    const top = useEditorStore.getState().project.parts.find((part) => part.id === 'cabinet-top')!
    expect(top.dimensions).toEqual({ width: 1000, height: 18, depth: 500 })
    expect(useEditorStore.getState().project.parts.filter((part) => part.kind === 'shelf')).toHaveLength(2)
  })
})
