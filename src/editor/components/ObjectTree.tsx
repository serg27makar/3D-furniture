import { useId, useState } from 'react'
import type { FurnitureUnit, PartV2, Selection } from '../../domain/types'
import { useEditorStore } from '../store'

interface PartRowsProps {
  parts: PartV2[]
  selectedPartId: string | null
  onSelect: (id: string) => void
}

function PartRows({ parts, selectedPartId, onSelect }: PartRowsProps) {
  return parts.map((part) => (
    <li key={part.id}>
      <button type="button" className="object-tree-node" aria-pressed={selectedPartId === part.id} onClick={() => onSelect(part.id)}>
        {part.name}
      </button>
    </li>
  ))
}

function UnitRow({ unit, selection }: { unit: FurnitureUnit; selection: Selection }) {
  const selectUnit = useEditorStore((state) => state.selectUnit)
  const selectPart = useEditorStore((state) => state.selectPart)
  const partsId = useId()
  const selectedPart = selection?.type === 'part' && selection.unitId === unit.id ? selection : null
  const [expanded, setExpanded] = useState(true)
  const [previousPart, setPreviousPart] = useState(selectedPart)
  if (selectedPart !== previousPart) {
    setPreviousPart(selectedPart)
    if (selectedPart !== null) setExpanded(true)
  }
  const hasHiddenSelection = !expanded && selectedPart !== null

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
        <PartRows parts={unit.parts} selectedPartId={selectedPart?.partId ?? null} onSelect={(id) => selectPart(id, unit.id)} />
      </ul>
    </li>
  )
}

export function ObjectTree() {
  const { units, looseParts } = useEditorStore((state) => state.project)
  const selection = useEditorStore((state) => state.selection)
  const selectPart = useEditorStore((state) => state.selectPart)
  const headingId = useId()
  const loosePartsId = useId()
  const selectedLoosePartId = selection?.type === 'part' && selection.unitId === undefined ? selection.partId : null

  return (
    <section className="object-tree" aria-labelledby={headingId}>
      <h2 id={headingId}>Об’єкти проєкту</h2>
      {units.length > 0 && <ul>{units.map((unit) => <UnitRow key={unit.id} unit={unit} selection={selection} />)}</ul>}
      {looseParts.length > 0 && (
        <>
          <h3 id={loosePartsId} className="eyebrow">Окремі деталі</h3>
          <ul aria-labelledby={loosePartsId}>
            <PartRows parts={looseParts} selectedPartId={selectedLoosePartId} onSelect={selectPart} />
          </ul>
        </>
      )}
    </section>
  )
}
