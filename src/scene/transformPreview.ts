import { useEditorStore, type PointerTransform, type PreviewToken } from '../editor/store'
import type { FaceCandidate } from '../geometry/snapping'

export function sameFaceSnap(a: FaceCandidate | undefined, b: FaceCandidate | undefined): boolean {
  return !!a && !!b ? a.kind === b.kind && a.axis === b.axis
    && a.movingSide === b.movingSide && a.targetSide === b.targetSide
    && a.moving.selection.partId === b.moving.selection.partId
    && a.target.selection.partId === b.target.selection.partId
    && a.target.selection.unitId === b.target.selection.unitId
    : a === b
}

export function beginTransformPreview(
  pointerTransform: PointerTransform, orbit: { enabled: boolean } | null, onEnd?: (committed: boolean) => void,
) {
  const state = useEditorStore.getState
  const token = state().beginPreview(pointerTransform)
  const startProject = state().project
  const orbitWasEnabled = orbit?.enabled ?? false
  if (orbit) orbit.enabled = false
  let active = true

  const finish = (commit: boolean) => {
    if (!active) return
    active = false
    unsubscribe()
    try {
      if (commit) state().commitPreview(token)
      else state().cancelPreview(token)
    } finally {
      if (orbit) orbit.enabled = orbitWasEnabled
      onEnd?.(commit)
    }
  }

  const unsubscribe = useEditorStore.subscribe(({ preview }) => {
    if (preview?.token !== token) finish(false)
  })

  return {
    startProject,
    get active() { return active },
    apply(command: (editor: ReturnType<typeof state>, token: PreviewToken) => boolean) {
      if (!active) return false
      try {
        const accepted = command(state(), token)
        if (!active) return false
        if (accepted) return true
        if (pointerTransform === 'resize') return false
        const { error } = state()
        finish(false)
        state().setError(error)
        return false
      } catch (error) {
        finish(false)
        throw error
      }
    },
    commit: () => finish(true),
    cancel: () => finish(false),
  }
}
