import { beforeEach, describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { useEditorStore } from '../editor/store'
import { exportProjectArchive, parseProjectArchive } from './projectArchive'

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg=='

describe('portable project archive', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('stores a shared custom texture once outside project.json and restores it', () => {
    useEditorStore.getState().addBoard()
    useEditorStore.getState().setSelectedTexture({ kind: 'custom', id: 'oak-1', tileMm: 300, rotationDeg: 270, dataUrl: image })
    useEditorStore.getState().duplicateSelectedPart()
    const project = useEditorStore.getState().project

    const archive = exportProjectArchive(project)
    const files = unzipSync(archive)
    expect(Object.keys(files).sort()).toEqual(['project.json', 'textures/oak-1.png'])
    expect(strFromU8(files['project.json'])).not.toContain('data:image')
    expect(parseProjectArchive(archive)).toEqual({ ok: true, project })
  })

  it('rejects a missing texture file instead of producing a partly textured project', () => {
    useEditorStore.getState().addBoard()
    useEditorStore.getState().setSelectedTexture({ kind: 'custom', id: 'oak-1', tileMm: 300, dataUrl: image })
    const files = unzipSync(exportProjectArchive(useEditorStore.getState().project))
    delete files['textures/oak-1.png']
    expect(parseProjectArchive(zipSync(files)).ok).toBe(false)
  })

  it('rejects malformed and oversized archive entries', () => {
    expect(parseProjectArchive(strToU8('not a zip')).ok).toBe(false)
    expect(parseProjectArchive(zipSync({ 'project.json': strToU8('a'.repeat(21_000_000)) })).ok).toBe(false)
  })

  it('rejects an image whose bytes do not match its file type', () => {
    useEditorStore.getState().addBoard()
    useEditorStore.getState().setSelectedTexture({ kind: 'custom', id: 'oak-1', tileMm: 300, dataUrl: image })
    const files = unzipSync(exportProjectArchive(useEditorStore.getState().project))
    files['textures/oak-1.png'] = strToU8('not an image')
    expect(parseProjectArchive(zipSync(files)).ok).toBe(false)
  })

  it('refuses to save more texture files than the importer accepts', () => {
    useEditorStore.getState().addBoard()
    const base = useEditorStore.getState().project.looseParts[0]
    const project = { ...useEditorStore.getState().project, looseParts: Array.from({ length: 501 }, (_, index) => ({
      ...base, id: `board-${index}`, material: { ...base.material,
        texture: { kind: 'custom' as const, id: `image-${index}`, tileMm: 300, dataUrl: image } },
    })) }
    expect(() => exportProjectArchive(project)).toThrow()
  })
})
