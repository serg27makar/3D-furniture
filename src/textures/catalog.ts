import type { MaterialTexture } from '../domain/types'

export const builtinTextures = [
  { id: 'oak-grain', name: 'Дуб, волокна', url: new URL('../assets/textures/oak-grain.svg', import.meta.url).href },
  { id: 'birch-plywood', name: 'Березова фанера', url: new URL('../assets/textures/birch-plywood.svg', import.meta.url).href },
  { id: 'linen-weave', name: 'Льняна тканина', url: new URL('../assets/textures/linen-weave.svg', import.meta.url).href },
] as const

export function textureSource(texture: MaterialTexture): string | undefined {
  return texture.kind === 'custom'
    ? texture.dataUrl
    : builtinTextures.find((candidate) => candidate.id === texture.id)?.url
}
