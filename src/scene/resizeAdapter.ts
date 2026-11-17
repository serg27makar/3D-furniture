import { getFinishedPartBounds, getFinishedUnitBounds } from '../domain/edgeBanding'
import { getTemplate } from '../domain/templates/registry'
import type { PartFace } from '../domain/transforms'
import type { FurnitureProjectV2, Selection } from '../domain/types'
import { partDimensionLabel, partDimensions } from '../editor/dimensionLabels'
import { getSelectedPart } from '../editor/store'
import { beginTransformPreview } from './transformPreview'
import { snappedMillimeterDelta, toScenePosition } from './units'

const axes = ['x', 'y', 'z'] as const

export interface ResizeFace extends PartFace {
  position: [number, number, number]
  disabled: boolean
  tooltip?: string
}

export function getResizeCage(project: FurnitureProjectV2, selection: Selection) {
  if (!selection) return
  const owner = project.units.find(({ id }) => id === selection.unitId)
  const part = getSelectedPart(project, selection)
  const bounds = selection.type === 'unit' ? getFinishedUnitBounds(owner?.parts ?? []) : part && getFinishedPartBounds(part)
  if (!bounds) return

  const midpoint = (axis: typeof axes[number]) => (bounds.min[axis] + bounds.max[axis]) / 2
  const span = (axis: typeof axes[number]) => bounds.max[axis] - bounds.min[axis]
  const origin = owner?.position ?? { x: 0, y: 0, z: 0 }
  const center = { x: midpoint('x') + origin.x, y: midpoint('y') + origin.y, z: midpoint('z') + origin.z }
  const unitTemplate = owner && getTemplate(owner.templateId, owner.templateVersion)
  const handles: ResizeFace[] = axes.flatMap((axis) => {
    const tooltip = part?.thicknessAxis === axis
      ? `Товщина змінюється у властивостях у полі «${partDimensionLabel(axis, part.thicknessAxis)}»`
      : selection.type === 'unit' && (!unitTemplate || !Number.isFinite(owner?.params[partDimensions[axis].key]))
        ? 'Розмір цієї одиниці не змінюється' : undefined
    return (['min', 'max'] as const).map((side) => ({
      axis, side, tooltip, disabled: tooltip !== undefined,
      position: toScenePosition({ ...center, [axis]: bounds[side][axis] + origin[axis] }),
    }))
  })
  return { selection, center: toScenePosition(center), size: toScenePosition({ x: span('x'), y: span('y'), z: span('z') }), handles }
}

export type ResizeTarget = NonNullable<ReturnType<typeof getResizeCage>>

export function beginResizeDrag(
  target: ResizeTarget, face: PartFace, orbit: { enabled: boolean } | null, onEnd?: () => void,
) {
  const handle = target.handles.find(({ axis, side }) => axis === face.axis && side === face.side)
  if (!handle || handle.disabled) return
  const { selection } = target
  const session = beginTransformPreview('resize', orbit, onEnd)
  let lastDelta = 0
  return {
    preview(sceneDelta: number) {
      const delta = snappedMillimeterDelta(sceneDelta)
      if (delta === lastDelta) return
      if (session.apply((state, token) => selection.type === 'unit'
        ? state.resizeUnitFace(selection.unitId, face, delta, token)
        : state.resizePartFace(selection, face, delta, token))) lastDelta = delta
    },
    commit: session.commit,
    cancel: session.cancel,
  }
}
