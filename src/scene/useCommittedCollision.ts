import { useMemo } from 'react'
import { useEditorStore } from '../editor/store'
import { analyzePlacement } from '../geometry/relations'
import { getInterferenceFeedback } from './feedbackModel'

export function useCommittedCollision() {
  const project = useEditorStore((state) => state.preview?.project ?? state.project)
  const selection = useEditorStore((state) => {
    const snapshot = state.preview ?? state
    return snapshot.collisionSelections[0] ?? snapshot.selection
  })
  return useMemo(() => selection ? getInterferenceFeedback(analyzePlacement(project, selection)) : undefined, [project, selection])
}
