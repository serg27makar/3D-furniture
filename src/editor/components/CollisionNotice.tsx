import { useId, useRef, useState } from 'react'
import type { Selection } from '../../domain/types'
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
  const activation = useRef<{ pointer?: NonNullable<Selection>; keyboard?: NonNullable<Selection> }>({})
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
        <button type="button" className="button ghost" aria-describedby={statusId}
          onPointerDown={(event) => {
            // Capture before a focused numeric field commits on blur.
            if (event.isPrimary && event.button === 0) activation.current.pointer = warning
          }}
          onPointerCancel={(event) => {
            if (event.isPrimary) activation.current.pointer = undefined
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== ' ')) return
            if (event.repeat) event.preventDefault()
            else activation.current.keyboard = warning
          }}
          onBlur={() => { activation.current.keyboard = undefined }}
          onClick={(event) => {
            const intended = event.detail === 0 ? activation.current.keyboard ?? warning : activation.current.pointer
            activation.current = {}
            const result = intended ? correctCollision(intended) : undefined
            setFeedback({
              revision: useEditorStore.getState().documentRevision,
              text: result?.kind === 'safe' ? 'Положення виправлено' : unavailableMessages[result?.reason ?? 'stale-warning'],
            })
          }}>
          Виправити автоматично
        </button>
      )}
    </div>
  )
}
