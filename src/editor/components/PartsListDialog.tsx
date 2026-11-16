import { useEditorStore } from '../store'

export function PartsListDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useEditorStore((state) => state.project)
  if (!open) return null
  const parts = project.units.flatMap((unit) => unit.parts).concat(project.looseParts)
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="parts-dialog" role="dialog" aria-modal="true" aria-labelledby="parts-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-head"><div><p className="eyebrow">Проєкт</p><h2 id="parts-title">Специфікація деталей</h2></div><button className="icon-button" aria-label="Закрити" onClick={onClose}>×</button></div>
        <div className="table-wrap"><table><thead><tr><th>Назва</th><th>Ш × В × Г, мм</th><th>Матеріал</th></tr></thead><tbody>
          {parts.map((part) => <tr key={part.id}><td>{part.name}</td><td>{part.dimensions.width} × {part.dimensions.height} × {part.dimensions.depth}</td><td>{part.material.name}</td></tr>)}
        </tbody></table></div>
        <div className="dialog-foot"><span>{parts.length} деталей</span><button className="button" onClick={onClose}>Готово</button></div>
      </section>
    </div>
  )
}
