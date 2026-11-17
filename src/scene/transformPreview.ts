import { useEditorStore, type PointerTransform, type PreviewToken } from '../editor/store'

export function beginTransformPreview(
  pointerTransform: PointerTransform, orbit: { enabled: boolean } | null, onEnd?: (committed: boolean) => void,
) {
  const state = useEditorStore.getState
  const token = state().beginPreview(pointerTransform)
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
