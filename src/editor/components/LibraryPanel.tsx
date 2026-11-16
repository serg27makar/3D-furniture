import { useState } from 'react'
import { useEditorStore } from '../store'
import { ObjectTree } from './ObjectTree'

export function LibraryPanel() {
  const addUnit = useEditorStore((state) => state.addUnit)
  const addBoard = useEditorStore((state) => state.addBoard)
  const addShelf = useEditorStore((state) => state.addShelf)
  const [size, setSize] = useState({ width: 800, height: 900, depth: 420 })
  const changeSize = (key: keyof typeof size, value: string) => {
    const number = Number(value)
    if (Number.isFinite(number) && number > 0) setSize((current) => ({ ...current, [key]: number }))
  }
  return (
    <aside className="panel library">
      <h2>Бібліотека</h2>
      <p className="eyebrow">Шаблони</p>
      <button className="asset-card" onClick={() => addUnit('cabinet', size)} aria-label="Створити тумбочку">
        <span className="asset-icon cabinet-icon" />
        <span><strong>Тумбочка</strong><small>800 × 900 × 420 мм</small></span>
      </button>
      <div className="template-size" aria-label="Габарити тумбочки">
        <label>Ш<input aria-label="Ширина тумбочки, мм" type="number" min="37" value={size.width} onChange={(event) => changeSize('width', event.target.value)} /></label>
        <label>В<input aria-label="Висота тумбочки, мм" type="number" min="37" value={size.height} onChange={(event) => changeSize('height', event.target.value)} /></label>
        <label>Г<input aria-label="Глибина тумбочки, мм" type="number" min="19" value={size.depth} onChange={(event) => changeSize('depth', event.target.value)} /></label>
      </div>
      <p className="eyebrow">Деталі</p>
      <button className="asset-card" onClick={addBoard} aria-label="Додати дошку">
        <span className="asset-icon board-icon" />
        <span><strong>Дошка</strong><small>Вільна прямокутна деталь</small></span>
      </button>
      <button className="button secondary wide" onClick={addShelf}>Додати полицю</button>
      <ObjectTree />
    </aside>
  )
}
