import { useRef } from 'react'
import type { MaterialTexture } from '../../domain/types'
import { builtinTextures, textureSource } from '../../textures/catalog'
import { useEditorStore } from '../store'
import { NumberField } from './NumberField'

const maxImageBytes = 5_000_000
const maxImageSide = 4096

async function readTexture(file: File): Promise<MaterialTexture> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Виберіть PNG, JPEG або WebP')
  }
  if (file.size > maxImageBytes) throw new Error('Зображення текстури має бути не більшим за 5 МБ')
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Не вдалося прочитати зображення'))
    reader.readAsDataURL(file)
  })
  await new Promise<void>((resolve, reject) => {
    const image = new Image()
    image.onload = () => image.width > 0 && image.height > 0
      && image.width <= maxImageSide && image.height <= maxImageSide
      ? resolve() : reject(new Error('Сторона зображення має бути не більшою за 4096 пікселів'))
    image.onerror = () => reject(new Error('Не вдалося відкрити зображення'))
    image.src = dataUrl
  })
  return { kind: 'custom', id: crypto.randomUUID(), tileMm: 300, dataUrl }
}

export function TexturePicker({ texture, onChange }: {
  texture?: MaterialTexture
  onChange: (texture?: MaterialTexture) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const setError = useEditorStore((state) => state.setError)
  const source = texture && textureSource(texture)
  const selection = texture?.kind === 'custom' ? 'custom' : texture?.id ?? 'none'
  const storedRotation = texture?.rotationDeg ?? 0
  const rotation = storedRotation > 180 ? storedRotation - 360 : storedRotation
  const turn = (delta: number) => {
    if (!texture) return
    onChange({ ...texture, rotationDeg: ((texture.rotationDeg ?? 0) + delta + 360) % 360 })
  }
  const upload = async (file?: File) => {
    if (!file) return
    try {
      onChange(await readTexture(file))
      setError(null)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не вдалося додати текстуру')
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  return <fieldset className="texture-fields"><legend>Текстура</legend>
    <label>Текстура
      <select aria-label="Текстура" value={selection} onChange={(event) => {
        const id = event.currentTarget.value
        if (id === 'none') onChange(undefined)
        else if (id !== 'custom') onChange({ kind: 'builtin', id, tileMm: texture?.tileMm ?? 300,
          rotationDeg: texture?.rotationDeg ?? 0 })
      }}>
        <option value="none">Без текстури</option>
        {builtinTextures.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        {texture?.kind === 'custom' && <option value="custom">Власне зображення</option>}
      </select>
    </label>
    <input ref={input} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp"
      aria-label="Файл текстури" onChange={(event) => void upload(event.currentTarget.files?.[0])} />
    <button type="button" className="button secondary wide" onClick={() => input.current?.click()}>Завантажити зображення</button>
    {source && <div className="texture-preview" role="img" aria-label="Перегляд текстури">
      <div className="texture-preview-image" style={{ backgroundImage: `url(${source})`, transform: `rotate(${-rotation}deg)` }} />
    </div>}
    {texture && <NumberField label="Повтор текстури, мм" value={texture.tileMm} min={1}
      onCommit={(tileMm) => { if (tileMm !== texture.tileMm) onChange({ ...texture, tileMm }) }} />}
    {texture && <div className="texture-rotation">
      <span>Напрямок: {rotation}°</span>
      <div>
        <button type="button" className="button secondary" aria-label="Повернути текстуру ліворуч на 90°" onClick={() => turn(90)}>↶ 90°</button>
        <button type="button" className="button secondary" aria-label="Повернути текстуру праворуч на 90°" onClick={() => turn(-90)}>↷ 90°</button>
      </div>
    </div>}
    <small>Зображення повторюється за розмірами деталі. До 5 МБ і 4096 × 4096 пікселів.</small>
  </fieldset>
}
