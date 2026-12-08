import { useId, useState } from 'react'
import type { FurnitureUnit, PartV2, Selection } from '../../domain/types'
import type { PartSelection } from '../../domain/transforms'
import { useEditorStore } from '../store'

interface PartRowsProps {
  parts: PartV2[]
  selectedPartIds: readonly string[]
  onSelect: (id: string, toggle: boolean) => void
}

function PartRows({ parts, selectedPartIds, onSelect }: PartRowsProps) {
  return parts.map((part) => (
    <li key={part.id}>
      <button type="button" className="object-tree-node" aria-pressed={selectedPartIds.includes(part.id)} onClick={(event) => onSelect(part.id, event.ctrlKey || event.shiftKey)}>
        {part.name}
      </button>
    </li>
  ))
}

function UnitRow({ unit, selection, selectedParts }: { unit: FurnitureUnit; selection: Selection; selectedParts: readonly PartSelection[] }) {
  const selectUnit = useEditorStore((state) => state.selectUnit)
  const selectPart = useEditorStore((state) => state.selectPart)
  const togglePart = useEditorStore((state) => (state as typeof state & { togglePart: (id: string, unitId?: string) => void }).togglePart)
  const partsId = useId()
  const selectedPart = selection?.type === 'part' && selection.unitId === unit.id ? selection : null
  const [expanded, setExpanded] = useState(true)
  const [previousPart, setPreviousPart] = useState(selectedPart)
  if (selectedPart !== previousPart) {
    setPreviousPart(selectedPart)
    if (selectedPart !== null) setExpanded(true)
  }
  const unitParts = selectedParts.filter((part) => part.unitId === unit.id)
  const hasHiddenSelection = !expanded && unitParts.length > 0

  return (
    <li>
      <div className="object-tree-unit">
        <button type="button" className="object-tree-toggle" aria-label={`Деталі: ${unit.name}`}
          aria-description={hasHiddenSelection ? 'Вибрано деталь' : undefined}
          aria-expanded={expanded} aria-controls={partsId} onClick={() => setExpanded(!expanded)}>
          <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
          {hasHiddenSelection && <span className="object-tree-selection-marker" aria-hidden="true" />}
        </button>
        <button type="button" className="object-tree-node" aria-pressed={selection?.type === 'unit' && selection.unitId === unit.id}
          onClick={() => selectUnit(unit.id)}>{unit.name}</button>
      </div>
      <ul id={partsId} className="object-tree-parts" hidden={!expanded}>
        <PartRows parts={unit.parts} selectedPartIds={unitParts.map((part) => part.partId)}
          onSelect={(id, toggle) => toggle ? togglePart(id, unit.id) : selectPart(id, unit.id)} />
      </ul>
    </li>
  )
}

export function ObjectTree() {
  const { units, looseParts } = useEditorStore((state) => state.project)
  const selection = useEditorStore((state) => state.selection)
  const selectPart = useEditorStore((state) => state.selectPart)
  const selectedParts = useEditorStore((state) => (state as typeof state & { selectedParts?: readonly PartSelection[] }).selectedParts)
  const togglePart = useEditorStore((state) => (state as typeof state & { togglePart: (id: string, unitId?: string) => void }).togglePart)
  const headingId = useId()
  const loosePartsId = useId()
  const highlightedParts = selection?.type === 'part' ? [...(selectedParts ?? []), selection] : (selectedParts ?? [])

  return (
    <section className="object-tree" aria-labelledby={headingId}>
      <h2 id={headingId}>Об’єкти проєкту</h2>
      <p>Ctrl/Shift + клік — множинний вибір деталей</p>
      {units.length > 0 && <ul>{units.map((unit) => <UnitRow key={unit.id} unit={unit} selection={selection} selectedParts={highlightedParts} />)}</ul>}
      {looseParts.length > 0 && (
        <>
          <h3 id={loosePartsId} className="eyebrow">Окремі деталі</h3>
          <ul aria-labelledby={loosePartsId}>
            <PartRows parts={looseParts} selectedPartIds={highlightedParts.filter((part) => part.unitId === undefined).map((part) => part.partId)}
              onSelect={(id, toggle) => toggle ? togglePart(id) : selectPart(id)} />
          </ul>
        </>
      )}
    </section>
  )
}
