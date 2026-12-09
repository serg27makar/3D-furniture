import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { migrateProject } from '../domain/migrateProject'
import type { FurnitureProjectV2, MaterialTexture, PartV2 } from '../domain/types'
import type { ParseResultV2 } from './projectFile'

const maxArchiveBytes = 20_000_000
const maxProjectBytes = 5_000_000
const maxTextureBytes = 5_000_000
const maxTotalBytes = 30_000_000
const textureId = /^[A-Za-z0-9_-]+$/
const dataUrlPattern = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/
const extension = { png: 'png', jpeg: 'jpg', webp: 'webp' } as const
const mimeByExtension = { png: 'png', jpg: 'jpeg', webp: 'webp' } as const

function allParts(project: FurnitureProjectV2): PartV2[] {
  return [...project.looseParts, ...project.units.flatMap((unit) => unit.parts)]
}

function bytesFromBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = ''
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
  }
  return btoa(binary)
}

function imagePath(texture: MaterialTexture): string {
  if (!textureId.test(texture.id) || !texture.dataUrl) throw new Error('Некоректна текстура')
  const match = dataUrlPattern.exec(texture.dataUrl)
  if (!match) throw new Error('Некоректна текстура')
  return `textures/${texture.id}.${extension[match[1] as keyof typeof extension]}`
}

function imageMatches(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'png') return bytes.length >= 24
    && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)
    && bytes[12] === 73 && bytes[13] === 72 && bytes[14] === 68 && bytes[15] === 82
  if (mime === 'jpeg') return bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216
    && bytes.at(-2) === 255 && bytes.at(-1) === 217
  return mime === 'webp' && bytes.length >= 16
    && strFromU8(bytes.subarray(0, 4)) === 'RIFF' && strFromU8(bytes.subarray(8, 12)) === 'WEBP'
}

export function exportProjectArchive(project: FurnitureProjectV2): Uint8Array {
  const copy = structuredClone(project)
  const files: Record<string, Uint8Array> = {}
  let totalTextureBytes = 0
  let textureCount = 0
  for (const part of allParts(copy)) {
    const texture = part.material.texture
    if (texture?.kind !== 'custom') continue
    const path = imagePath(texture)
    const [, mime, encoded] = dataUrlPattern.exec(texture.dataUrl!)!
    const bytes = bytesFromBase64(encoded)
    if (bytes.length > maxTextureBytes) throw new Error('Зображення текстури завелике')
    if (!imageMatches(bytes, mime)) throw new Error('Некоректне зображення текстури')
    if (files[path] && (files[path].length !== bytes.length || files[path].some((byte, i) => byte !== bytes[i]))) {
      throw new Error('Одна назва текстури має різні зображення')
    }
    if (!files[path]) {
      textureCount += 1
      totalTextureBytes += bytes.length
      if (textureCount > 500 || totalTextureBytes > maxTotalBytes) throw new Error('Забагато текстур у проєкті')
      files[path] = bytes
    }
    delete texture.dataUrl
    ;(texture as MaterialTexture & { path: string }).path = path
  }
  const projectBytes = strToU8(JSON.stringify({ archiveVersion: 1, ...copy }))
  if (projectBytes.length > maxProjectBytes || totalTextureBytes + projectBytes.length > maxTotalBytes) {
    throw new Error('Проєкт завеликий')
  }
  files['project.json'] = projectBytes
  const archive = zipSync(files, { level: 6 })
  if (archive.length > maxArchiveBytes) throw new Error('Архів завеликий')
  return archive
}

export function parseProjectArchive(bytes: Uint8Array): ParseResultV2 {
  try {
    if (bytes.length > maxArchiveBytes) throw new Error('Архів завеликий')
    let total = 0
    const names = new Set<string>()
    const files = unzipSync(bytes, { filter: (entry) => {
      if (names.has(entry.name) || (entry.name !== 'project.json' && !/^textures\/[A-Za-z0-9_-]+\.(png|jpg|webp)$/.test(entry.name))) {
        throw new Error('Некоректний вміст архіву')
      }
      names.add(entry.name)
      total += entry.originalSize
      if (entry.originalSize > (entry.name === 'project.json' ? maxProjectBytes : maxTextureBytes)
        || total > maxTotalBytes || names.size > 501) throw new Error('Архів завеликий')
      return true
    } })
    if (!files['project.json']) throw new Error('Немає опису проєкту')
    const value: unknown = JSON.parse(strFromU8(files['project.json']))
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Некоректний проєкт')
    const document = value as Record<string, unknown>
    if (document.archiveVersion !== 1 || document.version !== 2) throw new Error('Непідтримуваний архів')
    delete document.archiveVersion
    const project = document as unknown as FurnitureProjectV2
    const hydrated = new Map<string, string>()
    for (const part of allParts(project)) {
      const texture = part.material?.texture as (MaterialTexture & { path?: string }) | undefined
      if (texture?.kind !== 'custom') continue
      const path = texture.path
      if (!textureId.test(texture.id) || typeof path !== 'string'
        || !Object.hasOwn(files, path) || !path.startsWith(`textures/${texture.id}.`)) {
        throw new Error('Текстуру не знайдено в архіві')
      }
      const ext = path.split('.').at(-1) as keyof typeof mimeByExtension
      const mime = mimeByExtension[ext]
      if (!mime) throw new Error('Некоректна текстура')
      let dataUrl = hydrated.get(path)
      if (!dataUrl) {
        if (!imageMatches(files[path], mime)) throw new Error('Некоректне зображення текстури')
        dataUrl = `data:image/${mime};base64,${base64FromBytes(files[path])}`
        hydrated.set(path, dataUrl)
      }
      texture.dataUrl = dataUrl
      delete texture.path
    }
    return { ok: true, project: migrateProject(project) }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Не вдалося відкрити архів' }
  }
}

export async function validateProjectImages(project: FurnitureProjectV2): Promise<void> {
  const seen = new Set<string>()
  for (const part of allParts(project)) {
    const texture = part.material.texture
    if (texture?.kind !== 'custom' || !texture.dataUrl || seen.has(texture.dataUrl)) continue
    seen.add(texture.dataUrl)
    await new Promise<void>((resolve, reject) => {
      const image = new Image()
      image.onload = () => image.naturalWidth > 0 && image.naturalHeight > 0
        && image.naturalWidth <= 4096 && image.naturalHeight <= 4096
        ? resolve() : reject(new Error('Зображення текстури завелике'))
      image.onerror = () => reject(new Error('Некоректне зображення текстури'))
      image.src = texture.dataUrl!
    })
  }
}
