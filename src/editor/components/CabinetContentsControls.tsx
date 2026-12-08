import { useState } from 'react'
import { getCabinetOpenings } from '../../domain/templates/cabinetFacades'
import type { CabinetFacadeKind, FurnitureUnit } from '../../domain/types'
import { useEditorStore } from '../store'

const kindLabels: Record<CabinetFacadeKind, string> = {
  'drawer-stack': 'Шухляди',
  'hinged-single': 'Розпашні',
  'hinged-double': 'Подвійні розпашні',
  sliding: 'Розсувні',
  'horizontal-lift': 'Горизонтально-відкидні',
}

function initialCount(kind: CabinetFacadeKind): number {
  if (kind === 'hinged-single') return 1
  if (kind === 'hinged-double' || kind === 'sliding') return 2
  return 2
}

export function CabinetContentsControls({ unit }: { unit: FurnitureUnit }) {
  const current = useEditorStore((state) => state.project.units.find(({ id }) => id === unit.id)) ?? unit
  const addShelves = useEditorStore((state) => state.addCabinetShelves)
  const add = useEditorStore((state) => state.addCabinetFacade)
  const remove = useEditorStore((state) => state.removeCabinetFacade)
  const openings = getCabinetOpenings(current)
  const modules = current.facadeModules ?? []
  const shelfCount = current.parts.filter(({ kind }) => kind === 'shelf').length
  const [shelfQuantityText, setShelfQuantityText] = useState('1')
  const shelfQuantity = Number(shelfQuantityText)
  const validShelfQuantity = Number.isSafeInteger(shelfQuantity) && shelfQuantity >= 1 && shelfQuantity <= 10
  const [openingId, setOpeningId] = useState(openings[0]?.id ?? '')
  const [kind, setKind] = useState<CabinetFacadeKind>('drawer-stack')
  const [countText, setCountText] = useState('2')
  const opening = openings.find(({ id }) => id === openingId) ?? openings[0]
  const occupied = modules.some((module) => module.opening.id === opening?.id)
  const quantityLabel = kind === 'drawer-stack' ? 'Кількість шухляд' : 'Кількість стулок'
  const addLabel = kind === 'drawer-stack' ? 'Додати шухляди' : 'Додати дверцята'
  const count = Number(countText)
  const fixedCount = kind === 'hinged-single' || kind === 'hinged-double' || kind === 'sliding'
  const minCount = kind === 'sliding' ? 2 : 1
  const validCount = Number.isSafeInteger(count) && count >= minCount && count <= 8

  return (
    <fieldset className="cabinet-contents-controls">
      <legend>Наповнення шафи</legend>
      <section className="cabinet-contents-section" aria-labelledby={`shelves-${unit.id}`}>
        <div className="cabinet-contents-heading">
          <h3 id={`shelves-${unit.id}`}>Полиці</h3>
          <span>{shelfCount} в шафі</span>
        </div>
        <label>Кількість нових полиць
          <input aria-label="Кількість нових полиць" type="number" min={1} max={10} step={1}
            value={shelfQuantityText} onChange={(event) => setShelfQuantityText(event.target.value)} />
        </label>
        <button type="button" className="button secondary wide" disabled={!validShelfQuantity}
          onClick={() => validShelfQuantity && addShelves(unit.id, shelfQuantity)}>
          Додати полиці
        </button>
      </section>
      {current.templateId === 'cabinet' && <section className="cabinet-contents-section" aria-labelledby={`facades-${unit.id}`}>
        <div className="cabinet-contents-heading">
          <h3 id={`facades-${unit.id}`}>Шухляди й дверцята</h3>
        </div>
      {openings.length === 0 ? <p className="template-muted">Не знайдено доступних відділень. Перевірте боковини, верх, низ і полиці.</p> : <>
        <label>Відділення
          <select aria-label="Відділення" value={opening?.id ?? ''} onChange={(event) => setOpeningId(event.target.value)}>
            {openings.map((item, index) => (
              <option key={item.id} value={item.id}>Відділення {index + 1} · {Math.round(item.maxY - item.minY)} мм</option>
            ))}
          </select>
        </label>
        <label>Що додати
          <select aria-label="Що додати" value={kind} onChange={(event) => {
            const next = event.target.value as CabinetFacadeKind
            setKind(next)
            setCountText(String(initialCount(next)))
          }}>
            {(Object.keys(kindLabels) as CabinetFacadeKind[]).map((value) => <option key={value} value={value}>{kindLabels[value]}</option>)}
          </select>
        </label>
        <label>{quantityLabel}
          <input aria-label={quantityLabel} type="number" min={minCount} max={8} step={1} value={countText}
            disabled={fixedCount} onChange={(event) => setCountText(event.target.value)} />
        </label>
        {occupied && <p className="template-muted facade-notice" role="status">У цьому відділенні вже є фасад. Видаліть його, щоб вибрати інший тип.</p>}
        <button type="button" className="button secondary wide" disabled={!opening || occupied || !validCount}
          onClick={() => opening && validCount && add(kind, opening, count)}>
          {addLabel}
        </button>
      </>}
      <div className="facade-module-list">
        <strong>Додані шухляди й дверцята</strong>
        {modules.length === 0 ? <p className="template-muted">Фасади ще не додані.</p> : (
          <ul>
            {modules.map((module) => {
              const index = openings.findIndex(({ id }) => id === module.opening.id)
              const detail = module.kind === 'drawer-stack' ? `${module.count} шухл.` : `${module.count} стул.`
              return <li key={module.id}>
                <span><strong>{kindLabels[module.kind]}</strong><small>{index < 0 ? 'Відділення недоступне' : `Відділення ${index + 1}`} · {detail}</small></span>
                <button type="button" className="button secondary" aria-label={`Видалити фасад ${kindLabels[module.kind]} ${module.id}`}
                  onClick={() => remove(unit.id, module.id)}>Видалити</button>
              </li>
            })}
          </ul>
        )}
      </div>
      </section>}
    </fieldset>
  )
}
