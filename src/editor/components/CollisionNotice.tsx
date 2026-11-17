import type { InterferenceFeedback } from '../../scene/feedbackModel'

export function CollisionNotice({ collision }: { collision: InterferenceFeedback | undefined }) {
  if (!collision) return null
  return <div className="collision-notice" role="status" style={{ color: collision.color }}>{collision.label}</div>
}
