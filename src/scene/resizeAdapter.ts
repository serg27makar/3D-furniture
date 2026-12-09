import { getFinishedPartBounds, getFinishedUnitBounds } from '../domain/edgeBanding'
import { getTemplate } from '../domain/templates/registry'
import type { PartFace } from '../domain/transforms'
import type { Axis, FurnitureProjectV2, Position, Selection } from '../domain/types'
import { partDimensionLabel } from '../editor/dimensionLabels'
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

type Bounds = ReturnType<typeof getFinishedPartBounds>

function benchFaceCenter(
  parts: Bounds[], bounds: Bounds, { axis, side }: PartFace, offset: Position,
): ResizeFace['position'] {
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(bounds.min[axis]), Math.abs(bounds.max[axis]))
  const faceParts = parts.filter((part) => Math.abs(part[side][axis] - bounds[side][axis]) <= tolerance)
  const span = ({ min, max }: Bounds, dimension: Axis) => max[dimension] - min[dimension]
  const across = axis === 'x' ? 'z' : 'x'
  // At the arm ends, prefer a face across the full seat depth. At the top and bottom, prefer area.
  const coverage = (part: Bounds) => axis === 'y' ? span(part, 'x') * span(part, 'z') : span(part, across)
  const face = faceParts.reduce((widest, part) => {
    const difference = coverage(part) - coverage(widest)
    return difference > 0 || (difference === 0 && span(part, 'y') > span(widest, 'y')) ? part : widest
  })
  return getSceneBox(face, offset).center
}

export function getResizeCage(project: FurnitureProjectV2, selection: Selection) {
  if (!selection) return
  const owner = project.units.find(({ id }) => id === selection.unitId)
  const part = getSelectedPart(project, selection)
  const rotated = (candidate: NonNullable<typeof part>) =>
    (candidate.rotation && axes.some((axis) => candidate.rotation![axis] % 360 !== 0))
    || (candidate.edgeRotationAngle ?? 0) % 360 !== 0
  if (part && rotated(part)) return
  if (selection.type === 'unit' && owner?.parts.some((candidate) =>
    rotated(candidate))) return
  const bounds = selection.type === 'unit' ? getFinishedUnitBounds(owner?.parts ?? []) : part && getFinishedPartBounds(part)
  if (!bounds) return

  const { center, size } = getSceneBox(bounds, owner?.position)
  const unitTemplate = selection.type === 'unit' && owner ? getTemplate(owner.templateId, owner.templateVersion) : undefined
  const benchParts = owner && unitTemplate?.id === 'corner-bench' ? owner.parts.map(getFinishedPartBounds) : undefined
  const handles: ResizeFace[] = axes.flatMap((axis, index) => {
    const param = unitTemplate?.resizeParams[axis]
    const tooltip = part?.thicknessAxis === axis
      ? `Товщина змінюється у властивостях у полі «${partDimensionLabel(axis, part.thicknessAxis)}»`
      : selection.type === 'unit' && (!param || !Number.isFinite(owner?.params[param]))
        ? 'Розмір цієї одиниці не змінюється' : undefined
    return (['min', 'max'] as const).map((side) => {
      const position = benchParts && owner
        ? benchFaceCenter(benchParts, bounds, { axis, side }, owner.position)
        : [...center] as typeof center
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
