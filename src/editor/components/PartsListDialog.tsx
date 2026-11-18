import { calculateBandLength, calculateFinishedSize, calculateRawCutSize, edgeBandingSides } from '../../domain/edgeBanding'
import type { Dimensions } from '../../domain/types'
import { bandingSideLabel } from '../dimensionLabels'
import { useEditorStore } from '../store'

const millimeters = new Intl.NumberFormat('uk-UA', { maximumSignificantDigits: 15 })

function formatSize({ width, height, depth }: Dimensions): string {
  return [width, height, depth].map(millimeters.format).join(' × ')
}

export function PartsListDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useEditorStore((state) => state.project)
  if (!open) return null
  const parts = project.units.flatMap((unit) => unit.parts).concat(project.looseParts)
  const rows = parts.map((part) => ({ part, bandLength: calculateBandLength(part) }))
  const total = rows.reduce((length, row) => length + row.bandLength, 0)
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="parts-dialog" role="dialog" aria-modal="true" aria-labelledby="parts-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-head"><div><p className="eyebrow">Проєкт</p><h2 id="parts-title">Специфікація деталей</h2></div><button className="icon-button" aria-label="Закрити" onClick={onClose}>×</button></div>
        <div className="table-wrap">
          <table className="parts-table">
            <thead><tr>
              <th scope="col">Назва</th>
              <th scope="col">Готовий розмір<br />Ш × В × Г, мм</th>
              <th scope="col">Розмір заготовки<br />Ш × В × Г, мм</th>
              <th scope="col">Матеріал</th>
              <th scope="col">Сторони з кромкою</th>
              <th scope="col">Товщина кромки, мм</th>
              <th scope="col">Довжина кромки, мм</th>
            </tr></thead>
            <tbody>
              {rows.map(({ part, bandLength }) => {
                const sides = edgeBandingSides.filter((side) => part.edgeBanding.sides.includes(side))
                return (
                  <tr key={part.id}>
                    <td>{part.name}</td>
                    <td className="part-size-cell">{formatSize(calculateFinishedSize(part))}</td>
                    <td className="part-size-cell">{formatSize(calculateRawCutSize(part))}</td>
                    <td>{part.material.name}</td>
                    <td>{sides.map((side) => bandingSideLabel(part.thicknessAxis, side)).join(', ') || '—'}</td>
                    <td>{sides.length ? millimeters.format(part.edgeBanding.thickness) : '—'}</td>
                    <td>{Number.isFinite(bandLength) ? millimeters.format(bandLength) : 'Поза діапазоном'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="dialog-foot">
          <div className="parts-totals">
            <span>Деталей — {parts.length}</span>
            <span>{Number.isFinite(total) ? `Усього кромки — ${millimeters.format(total)} мм` : 'Загальна довжина кромки поза допустимим діапазоном'}</span>
          </div>
          <button className="button" onClick={onClose}>Готово</button>
        </div>
      </section>
    </div>
  )
}
