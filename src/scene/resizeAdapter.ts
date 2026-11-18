import { getFinishedPartBounds, getFinishedUnitBounds } from '../domain/edgeBanding'
import { getTemplate } from '../domain/templates/registry'
import type { PartFace } from '../domain/transforms'
import type { FurnitureProjectV2, Selection } from '../domain/types'
import { partDimensionLabel, partDimensions } from '../editor/dimensionLabels'
import { getSelectedPart, useEditorStore } from '../editor/store'
import { snapTransform, type FaceCandidate } from '../geometry/snapping'
import { beginTransformPreview, sameFaceSnap } from './transformPreview'
import { getSceneBox, millimetersToSceneUnits, sceneUnitsToMillimeters } from './units'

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

  const { center, size } = getSceneBox(bounds, owner?.position)
  const unitTemplate = owner && getTemplate(owner.templateId, owner.templateVersion)
  const handles: ResizeFace[] = axes.flatMap((axis, index) => {
    const tooltip = part?.thicknessAxis === axis
      ? `Товщина змінюється у властивостях у полі «${partDimensionLabel(axis, part.thicknessAxis)}»`
      : selection.type === 'unit' && (!unitTemplate || !Number.isFinite(owner?.params[partDimensions[axis].key]))
        ? 'Розмір цієї одиниці не змінюється' : undefined
    return (['min', 'max'] as const).map((side) => {
      const position = [...center] as typeof center
      position[index] = millimetersToSceneUnits(bounds[side][axis] + (owner?.position[axis] ?? 0))
      return { axis, side, tooltip, disabled: tooltip !== undefined, position }
    })
  })
  return { selection, center, size, handles }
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
  let lastSnap: FaceCandidate | undefined
  return {
    preview(sceneDelta: number) {
      if (!session.active) return
      const { transform, snap } = snapTransform(session.startProject, selection, {
        type: 'resize', face, delta: sceneUnitsToMillimeters(sceneDelta),
      }, { faceSnap: useEditorStore.getState().faceSnap })
      if (!transform || (transform.delta === lastDelta && sameFaceSnap(lastSnap, snap))) return
      const { delta } = transform
      if (session.apply((state, token) => selection.type === 'unit'
        ? state.resizeUnitFace(selection.unitId, face, delta, token, snap)
        : state.resizePartFace(selection, face, delta, token, snap))) {
        lastDelta = delta
        lastSnap = snap
      }
    },
    commit: session.commit,
    cancel: session.cancel,
  }
}
