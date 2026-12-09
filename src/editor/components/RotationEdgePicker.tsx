import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { rotationEdges } from '../../domain/rotation'
import type { PartV2, RotationEdge } from '../../domain/types'
import { useEditorStore } from '../store'

const sideName = {
  x: { min: 'ліворуч', max: 'праворуч' },
  y: { min: 'знизу', max: 'зверху' },
  z: { min: 'ззаду', max: 'спереду' },
} as const
const axisName = { x: 'вздовж ширини', y: 'вертикальний', z: 'вздовж глибини' } as const

function edgeLabel(edge: RotationEdge) {
  const other = (['x', 'y', 'z'] as const).filter((axis) => axis !== edge.axis)
  return `${axisName[edge.axis]} край: ${sideName[other[0]][edge.first]}, ${sideName[other[1]][edge.second]}`
}

const choices: { key: string; label: string; edge?: RotationEdge }[] = [
  { key: 'center', label: 'Центр деталі' },
  ...rotationEdges.map((edge) => ({ key: `${edge.axis}:${edge.first}:${edge.second}`, label: edgeLabel(edge), edge })),
]

function placement(anchor: HTMLButtonElement): CSSProperties {
  const rect = anchor.getBoundingClientRect()
  const width = Math.min(Math.max(rect.width, 252), window.innerWidth - 16)
  const topSafe = 72
  const aboveSpace = Math.max(0, rect.top - topSafe - 4)
  const belowSpace = Math.max(0, window.innerHeight - rect.bottom - 12)
  const above = belowSpace < 360 && aboveSpace > belowSpace
  const maxHeight = Math.min(360, above ? aboveSpace : belowSpace)
  return {
    position: 'fixed',
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    top: above ? rect.top - maxHeight - 4 : rect.bottom + 4,
    width,
    maxHeight,
  }
}

export function RotationEdgePicker({ part, onSelect }: { part: PartV2; onSelect: (edge?: RotationEdge) => void }) {
  const setHover = useEditorStore((state) => state.setRotationEdgeHover)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const currentKey = part.rotationEdge
    ? `${part.rotationEdge.axis}:${part.rotationEdge.first}:${part.rotationEdge.second}` : 'center'
  const currentIndex = choices.findIndex((choice) => choice.key === currentKey)

  const preview = (index: number) => {
    setActive(index)
    const edge = choices[index].edge
    setHover(edge ? { partId: part.id, edge } : undefined)
  }
  const close = useCallback(() => {
    setOpen(false)
    setHover(undefined)
    setActive(null)
  }, [setHover])
  const openMenu = () => {
    if (button.current) setMenuStyle(placement(button.current))
    setActive(currentIndex)
    setOpen(true)
  }
  const choose = (index: number) => {
    onSelect(choices[index].edge)
    close()
    button.current?.focus()
  }

  useEffect(() => () => setHover(undefined), [setHover])
  useEffect(() => {
    if (!open) return
    const outsidePointer = (event: PointerEvent) => {
      if (!button.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) close()
    }
    const outsideFocus = (event: FocusEvent) => {
      if (!button.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) close()
    }
    const reposition = () => { if (button.current) setMenuStyle(placement(button.current)) }
    document.addEventListener('pointerdown', outsidePointer)
    document.addEventListener('focusin', outsideFocus)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('pointerdown', outsidePointer)
      document.removeEventListener('focusin', outsideFocus)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open, close])

  return <div className="rotation-edge-picker">
    <span className="rotation-edge-picker-label">Вісь обертання</span>
    <button ref={button} type="button" role="combobox" aria-label="Вісь обертання" aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? 'rotation-edge-options' : undefined}
      aria-activedescendant={open && active !== null ? `rotation-edge-option-${active}` : undefined}
      className="rotation-edge-picker-trigger" onClick={() => open ? close() : openMenu()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) { event.preventDefault(); close(); return }
        if (event.key === 'Tab' && open) { close(); return }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          if (!open) openMenu()
          const step = event.key === 'ArrowDown' ? 1 : -1
          preview(((active ?? currentIndex) + step + choices.length) % choices.length)
        } else if ((event.key === 'Enter' || event.key === ' ') && open) {
          event.preventDefault()
          choose(active ?? currentIndex)
        }
      }}>
      <span>{choices[currentIndex]?.label ?? 'Центр деталі'}</span><span aria-hidden="true">▾</span>
    </button>
    {open && createPortal(<div ref={menu} id="rotation-edge-options" role="listbox" aria-label="Вісь обертання"
      className="rotation-edge-picker-menu" style={menuStyle} onPointerLeave={() => setHover(undefined)}>
      {choices.map((choice, index) => <button key={choice.key} id={`rotation-edge-option-${index}`} type="button"
        role="option" aria-selected={choice.key === currentKey} className={active === index ? 'active' : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onPointerEnter={() => preview(index)} onFocus={() => preview(index)} onClick={() => choose(index)}>
        {choice.label}
      </button>)}
    </div>, document.body)}
  </div>
}
