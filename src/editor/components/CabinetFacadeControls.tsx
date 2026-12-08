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

export function CabinetFacadeControls({ unit }: { unit: FurnitureUnit }) {
  const current = useEditorStore((state) => state.project.units.find(({ id }) => id === unit.id)) ?? unit
  const add = useEditorStore((state) => state.addCabinetFacade)
  const remove = useEditorStore((state) => state.removeCabinetFacade)
  const openings = getCabinetOpenings(current)
  const modules = current.facadeModules ?? []
  const [openingId, setOpeningId] = useState(openings[0]?.id ?? '')
  const [kind, setKind] = useState<CabinetFacadeKind>('drawer-stack')
  const [countText, setCountText] = useState('2')
  const opening = openings.find(({ id }) => id === openingId) ?? openings[0]
  const occupied = modules.some((module) => module.opening.id === opening?.id)
  const quantityLabel = kind === 'drawer-stack' ? 'Кількість шухляд' : 'Кількість стулок'
  const count = Number(countText)
  const fixedCount = kind === 'hinged-single' || kind === 'hinged-double' || kind === 'sliding'
  const minCount = kind === 'sliding' ? 2 : 1
  const validCount = Number.isSafeInteger(count) && count >= minCount && count <= 8

  return (
    <fieldset className="facade-controls">
      <legend>Фасади шафи</legend>
      {openings.length === 0 ? <p className="template-muted">Не знайдено доступних відділень. Перевірте боковини, верх, низ і полиці.</p> : <>
        <label>Відділення
          <select aria-label="Відділення" value={opening?.id ?? ''} onChange={(event) => setOpeningId(event.target.value)}>
            {openings.map((item, index) => (
              <option key={item.id} value={item.id}>Відділення {index + 1} · {Math.round(item.maxY - item.minY)} мм</option>
            ))}
          </select>
        </label>
        <label>Тип фасаду
          <select aria-label="Тип фасаду" value={kind} onChange={(event) => {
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
          Додати фасад
        </button>
      </>}
      <div className="facade-module-list">
        <strong>Додані фасади</strong>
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
    </fieldset>
  )
}
