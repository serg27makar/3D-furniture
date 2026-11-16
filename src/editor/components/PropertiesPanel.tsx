import { useEditorStore } from '../store'
import { NumberField } from './NumberField'
import { materials } from '../factories'

export function PropertiesPanel() {
  const project = useEditorStore((state) => state.project)
  const selectedId = useEditorStore((state) => state.selectedPartId)
  const update = useEditorStore((state) => state.updateSelected)
  const remove = useEditorStore((state) => state.deleteSelected)
  const setMaterial = useEditorStore((state) => state.setSelectedMaterial)
  const documentRevision = useEditorStore((state) => state.documentRevision)
  const selected = project.parts.find((part) => part.id === selectedId)
  if (!selected) return <aside className="panel properties empty"><div><h2>Властивості</h2><p>Виберіть деталь на сцені або додайте її з бібліотеки.</p></div></aside>

  const dimension = (key: 'width' | 'height' | 'depth') => (value: number) => update({ dimensions: { ...selected.dimensions, [key]: value } })
  const position = (key: 'x' | 'y' | 'z') => (value: number) => update({ position: { ...selected.position, [key]: value } })
  return (
    <aside className="panel properties">
      <h2>Властивості</h2>
      <div className="selection-name"><strong>{selected.name}</strong><span>{{ panel: 'панель', shelf: 'полиця', board: 'дошка', back: 'задня стінка' }[selected.kind]}</span></div>
      <fieldset><legend>Розміри</legend>
        <NumberField key={`${selected.id}-width-${documentRevision}`} label="Ширина, мм" min={0.001} value={selected.dimensions.width} onCommit={dimension('width')} />
        <NumberField key={`${selected.id}-height-${documentRevision}`} label="Висота, мм" min={0.001} value={selected.dimensions.height} onCommit={dimension('height')} />
        <NumberField key={`${selected.id}-depth-${documentRevision}`} label="Глибина, мм" min={0.001} value={selected.dimensions.depth} onCommit={dimension('depth')} />
      </fieldset>
      <fieldset><legend>Положення</legend>
        <NumberField key={`${selected.id}-x-${documentRevision}`} label="X, мм" value={selected.position.x} onCommit={position('x')} />
        <NumberField key={`${selected.id}-y-${documentRevision}`} label="Y, мм" value={selected.position.y} onCommit={position('y')} />
        <NumberField key={`${selected.id}-z-${documentRevision}`} label="Z, мм" value={selected.position.z} onCommit={position('z')} />
      </fieldset>
      <fieldset><legend>Матеріал</legend><div className="material-row"><span style={{ background: selected.material.color }} /><label>Матеріал<select aria-label="Матеріал" value={selected.material.id} onChange={(event) => setMaterial(event.target.value)}>{materials.map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}</select></label></div></fieldset>
      <button className="button danger wide" onClick={remove}>Видалити деталь</button>
    </aside>
  )
}
