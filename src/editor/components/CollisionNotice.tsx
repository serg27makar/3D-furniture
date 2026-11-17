import { useId, useState } from 'react'
import type { InterferenceFeedback } from '../../scene/feedbackModel'
import { useEditorStore } from '../store'

const unavailableMessages = {
  'no-interference': 'Цей перетин уже усунуто',
  'stale-warning': 'Цей перетин уже не актуальний',
  'preview-active': 'Завершіть поточне переміщення',
  'invalid-geometry': 'Не вдалося перевірити геометрію',
  'no-safe-position': 'Безпечне автоматичне положення не знайдено',
}

export function CollisionNotice({ collision }: { collision: InterferenceFeedback | undefined }) {
  const warning = useEditorStore((state) => state.collisionSelections[0])
  const revision = useEditorStore((state) => state.documentRevision)
  const previewActive = useEditorStore((state) => state.preview !== null)
  const correctCollision = useEditorStore((state) => state.correctCollision)
  const [feedback, setFeedback] = useState<{ revision: number; text: string }>()
  const statusId = useId()
  const message = feedback?.revision === revision ? feedback.text : undefined
  if (previewActive || (!collision && !message)) return null

  return (
    <div className="collision-notice">
      <div id={statusId} role="status" className="collision-notice-status">
        {collision && <span style={{ color: collision.color }}>{collision.label}</span>}
        {message && <span>{message}</span>}
      </div>
      {collision && warning && (
        <button type="button" className="button ghost" aria-describedby={statusId} onClick={() => {
          const result = correctCollision(warning)
          setFeedback({
            revision: useEditorStore.getState().documentRevision,
            text: result.kind === 'safe' ? 'Положення виправлено' : unavailableMessages[result.reason],
          })
        }}>
          Виправити автоматично
        </button>
      )}
    </div>
  )
}
