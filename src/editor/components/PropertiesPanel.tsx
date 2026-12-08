import { edgeBandingSides } from '../../domain/edgeBanding'
import { moveGroup, rotateGroup, scaleGroup } from '../../domain/groupTransforms'
import { roundAngle, rotationEdges } from '../../domain/rotation'
import { getTemplate } from '../../domain/templates/registry'
import type { Axis, Dimensions, EdgeBanding, FurnitureUnit, Position } from '../../domain/types'
import { bandingSideLabel, partDimensionLabel, partDimensions } from '../dimensionLabels'
import { getSelectedPart, useEditorStore } from '../store'
import { NumberField } from './NumberField'
import { CabinetContentsControls } from './CabinetContentsControls'
import { materials } from '../factories'

function PositionFields({ position, onChange }: { position: Position; onChange: (axis: Axis, value: number) => void }) {
  return (
    <fieldset><legend>Положення</legend>
      {(['x', 'y', 'z'] as const).map((axis) => (
        <NumberField key={axis} label={`${axis.toUpperCase()}, мм`} value={position[axis]}
          onCommit={(value) => onChange(axis, value)} />
      ))}
    </fieldset>
  )
}

const unitDimensions = {
  width: 'Ширина, мм',
  height: 'Висота, мм',
  leftLength: 'Довжина лівого крила, мм',
  rightLength: 'Довжина правого крила, мм',
  depth: 'Глибина, мм',
  seatHeight: 'Висота сидіння, мм',
  totalHeight: 'Загальна висота, мм',
  legClearance: 'Просвіт для ніг, мм',
  plinthRecess: 'Заглиблення цоколя, мм',
  panelThickness: 'Товщина плити, мм',
  cushionThickness: 'Товщина подушки, мм',
  backThickness: 'Товщина спинки, мм',
}

const edgeSideName = {
  x: { min: 'ліворуч', max: 'праворуч' },
  y: { min: 'знизу', max: 'зверху' },
  z: { min: 'ззаду', max: 'спереду' },
} as const
const edgeAxisName = { x: 'вздовж ширини', y: 'вертикальний', z: 'вздовж глибини' } as const
function rotationEdgeLabel(edge: (typeof rotationEdges)[number]) {
  const other = (['x', 'y', 'z'] as const).filter((axis) => axis !== edge.axis)
  return `${edgeAxisName[edge.axis]} край: ${edgeSideName[other[0]][edge.first]}, ${edgeSideName[other[1]][edge.second]}`
}

type SaveTemplateHandler = (unit: FurnitureUnit, opener: HTMLButtonElement) => void

function GroupProperties({ count }: { count: number }) {
  const transform = useEditorStore((state) => state.transformGroup)
  const vector = (axis: Axis, value: number) => ({ x: axis === 'x' ? value : 0, y: axis === 'y' ? value : 0, z: axis === 'z' ? value : 0 })
  return <aside className="panel properties">
    <h2>Властивості</h2><div className="selection-name"><strong>Вибрано деталей: {count}</strong></div>
    <fieldset><legend>Переміщення групи</legend>
      {(['x', 'y', 'z'] as const).map((axis) => <NumberField key={axis} label={`Зсув ${axis.toUpperCase()}, мм`} value={0}
        onCommit={(value) => { if (value) transform((project, parts) => moveGroup(project, parts, vector(axis, value))) }} />)}
    </fieldset>
    <fieldset><legend>Обертання групи</legend>
      {(['x', 'y', 'z'] as const).map((axis) => <NumberField key={axis} label={`Поворот ${axis.toUpperCase()}, °`} value={0}
        onCommit={(value) => { if (roundAngle(value)) transform((project, parts) => rotateGroup(project, parts, vector(axis, roundAngle(value)))) }} />)}
    </fieldset>
    <fieldset><legend>Розмір групи</legend>
      <NumberField label="Масштаб, %" value={100} min={0.001} onCommit={(value) => {
        if (value !== 100) transform((project, parts) => scaleGroup(project, parts, value / 100))
      }} />
      <small>Масштабування пропорційне для всіх осей.</small>
    </fieldset>
  </aside>
}

function hasCabinetStructure(unit: FurnitureUnit): boolean {
  return ['left', 'right', 'top', 'bottom'].every((role) => unit.parts.some((part) => part.role === role))
}

function UnitProperties({ unit, onSaveTemplate }: { unit: FurnitureUnit; onSaveTemplate?: SaveTemplateHandler }) {
  const moveUnit = useEditorStore((state) => state.moveUnit)
  const resizeUnit = useEditorStore((state) => state.resizeUnit)
  const duplicateUnit = useEditorStore((state) => state.duplicateUnit)
  const removeUnit = useEditorStore((state) => state.removeUnit)
  const template = getTemplate(unit.templateId, unit.templateVersion)
  const sizeFields = Object.entries(unitDimensions).filter(([key]) => Object.hasOwn(unit.params, key))
  const committedUnit = () => {
    const { project, preview, selection } = useEditorStore.getState()
    if (selection?.type !== 'unit' || selection.unitId !== unit.id) return
    return (preview?.project ?? project).units.find(({ id }) => id === unit.id)
  }

  return (
    <aside className="panel properties">
      <h2>Властивості</h2>
      <div className="selection-name"><strong>{unit.name}</strong><span>меблева одиниця</span></div>
      {template && sizeFields.length > 0 && (
        <fieldset><legend>Габарити</legend>
          {sizeFields.map(([key, label]) => (
            <NumberField key={key} label={label} min={0} value={unit.params[key]}
              onCommit={(value) => {
                const current = committedUnit()
                if (current && current.params[key] !== value) resizeUnit(unit.id, { [key]: value })
              }} />
          ))}
        </fieldset>
      )}
      {hasCabinetStructure(unit) && <CabinetContentsControls unit={unit} />}
      <PositionFields position={unit.position} onChange={(axis, value) => {
        const current = committedUnit()
        if (current && current.position[axis] !== value) moveUnit(unit.id, { ...current.position, [axis]: value })
      }} />
      <div className="properties-actions">
        {onSaveTemplate && <button type="button" className="button secondary wide" onClick={(event) => {
          const current = committedUnit()
          if (current) onSaveTemplate(current, event.currentTarget)
        }}>Зберегти як шаблон</button>}
        <button type="button" className="button secondary" onClick={() => duplicateUnit(unit.id)}>Дублювати</button>
        <button type="button" className="button danger" onClick={() => removeUnit(unit.id)}>Видалити</button>
      </div>
    </aside>
  )
}

export function PropertiesPanel({ onSaveTemplate }: { onSaveTemplate?: SaveTemplateHandler }) {
  const selectedCount = useEditorStore((state) => state.selectedParts.length)
  const selected = useEditorStore((state) => getSelectedPart(state.project, state.selection))
  const unit = useEditorStore(({ project, selection }) => selection?.type === 'unit'
    ? project.units.find((candidate) => candidate.id === selection.unitId)
    : undefined)
  const selectedOwner = useEditorStore(({ project, selection }) => selection?.type === 'part' && selection.unitId !== undefined
    ? project.units.find((candidate) => candidate.id === selection.unitId)
    : undefined)
  const update = useEditorStore((state) => state.updateSelected)
  const setRotationEdge = useEditorStore((state) => state.setSelectedRotationEdge)
  const duplicate = useEditorStore((state) => state.duplicateSelectedPart)
  const remove = useEditorStore((state) => state.deleteSelected)
  const setMaterial = useEditorStore((state) => state.setSelectedMaterial)
  if (selectedCount > 1) return <GroupProperties count={selectedCount} />
  if (unit) return <UnitProperties key={unit.id} unit={unit} onSaveTemplate={onSaveTemplate} />
  if (!selected) return <aside className="panel properties empty"><div><h2>Властивості</h2><p>Виберіть меблеву одиницю або деталь.</p></div></aside>

  const committedPart = () => {
    const { project, preview, selection } = useEditorStore.getState()
    const current = getSelectedPart(preview?.project ?? project, selection)
    return current?.id === selected.id ? current : undefined
  }
  const dimension = (key: keyof Dimensions) => (value: number) => {
    const current = committedPart()
    if (current && current.dimensions[key] !== value) update({ dimensions: { ...current.dimensions, [key]: value } })
  }
  const updateBanding = (change: (current: EdgeBanding) => EdgeBanding) => {
    const current = committedPart()?.edgeBanding
    if (!current) return
    const edgeBanding = change(current)
    if (edgeBanding !== current) update({ edgeBanding })
  }
  const currentMaterial = selected.material
  const hasLibraryMaterial = materials.some((material) => material.id === currentMaterial.id)
  return (
    <aside key={selected.id} className="panel properties">
      <h2>Властивості</h2>
      <div className="selection-name"><strong>{selected.name}</strong><span>{{ panel: 'панель', shelf: 'полиця', board: 'дошка', back: 'задня стінка' }[selected.kind]}</span></div>
      {selectedOwner && hasCabinetStructure(selectedOwner) && <CabinetContentsControls unit={selectedOwner} />}
      <fieldset><legend>Розміри</legend>
        {(['x', 'y', 'z'] as const).map((axis) => {
          const { key } = partDimensions[axis]
          return <NumberField key={axis} label={partDimensionLabel(axis, selected.thicknessAxis)}
            min={0.001} value={selected.dimensions[key]} onCommit={dimension(key)} />
        })}
      </fieldset>
      <PositionFields position={selected.localPosition} onChange={(axis, value) => {
        const current = committedPart()
        if (current && current.localPosition[axis] !== value) update({ localPosition: { ...current.localPosition, [axis]: value } })
      }} />
      <fieldset><legend>Нахил</legend>
        <label>Вісь обертання
          <select aria-label="Вісь обертання" value={selected.rotationEdge ? `${selected.rotationEdge.axis}:${selected.rotationEdge.first}:${selected.rotationEdge.second}` : 'center'}
            onChange={(event) => {
              const edge = rotationEdges.find(({ axis, first, second }) => `${axis}:${first}:${second}` === event.currentTarget.value)
              setRotationEdge(edge)
            }}>
            <option value="center">Центр деталі</option>
            {rotationEdges.map((edge) => <option key={`${edge.axis}:${edge.first}:${edge.second}`} value={`${edge.axis}:${edge.first}:${edge.second}`}>{rotationEdgeLabel(edge)}</option>)}
          </select>
        </label>
        {selected.rotationEdge ? <>
          <NumberField label="Кут навколо краю, °" value={selected.edgeRotationAngle ?? 0} onCommit={(value) => {
            const current = committedPart()
            const angle = roundAngle(value)
            if (current && current.edgeRotationAngle !== angle) update({ edgeRotationAngle: angle })
          }} />
          <small>Обертання відбувається навколо вибраного краю. Край можна вибрати й у сцені.</small>
        </> : (['x', 'y', 'z'] as const).map((axis) => (
          <NumberField key={axis} label={`Кут ${axis.toUpperCase()}, °`} value={selected.rotation?.[axis] ?? 0}
            onCommit={(value) => {
              const current = committedPart()
              const rotation = current?.rotation ?? { x: 0, y: 0, z: 0 }
              const angle = roundAngle(value)
              if (current && rotation[axis] !== angle) update({ rotation: { ...rotation, [axis]: angle } })
            }} />
        ))}
        {selected.rotation && (['x', 'y', 'z'] as const).some((axis) => selected.rotation![axis] % 360 !== 0) &&
          <small>Розміри повернутої деталі змінюються у властивостях.</small>}
      </fieldset>
      <fieldset className="banding-fields"><legend>Кромка</legend>
        {edgeBandingSides.map((side) => (
          <label key={side} className="banding-checkbox">
            <input type="checkbox" checked={selected.edgeBanding.sides.includes(side)}
              onChange={(event) => {
                const checked = event.currentTarget.checked
                updateBanding((current) => ({
                  ...current,
                  sides: edgeBandingSides.filter((candidate) => candidate === side ? checked : current.sides.includes(candidate)),
                }))
              }} />
            {bandingSideLabel(selected.thicknessAxis, side)}
          </label>
        ))}
        <div className="banding-thickness">
          <NumberField label="Товщина кромки, мм" min={Number.MIN_VALUE} value={selected.edgeBanding.thickness}
            onCommit={(thickness) => updateBanding((current) => (
              current.thickness === thickness ? current : { ...current, thickness }
            ))} />
        </div>
        <label className="banding-checkbox banding-include">
          <input type="checkbox" checked={selected.edgeBanding.includedInFinishedSize}
            onChange={(event) => {
              const includedInFinishedSize = event.currentTarget.checked
              updateBanding((current) => ({ ...current, includedInFinishedSize }))
            }} />
          Розміри деталі вже враховують кромку
        </label>
      </fieldset>
      <fieldset><legend>Матеріал</legend>
        <div className="material-row">
          <span style={{ background: currentMaterial.color }} />
          <label>Матеріал
            <select aria-label="Матеріал" value={currentMaterial.id} onChange={(event) => setMaterial(event.target.value)}>
              {!hasLibraryMaterial && <option value={currentMaterial.id}>{currentMaterial.name}</option>}
              {materials.map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}
            </select>
          </label>
        </div>
      </fieldset>
      <div className="properties-actions">
        <button type="button" className="button secondary wide" onClick={duplicate}>Дублювати деталь</button>
        <button type="button" className="button danger wide" onClick={remove}>Видалити деталь</button>
      </div>
    </aside>
  )
}
