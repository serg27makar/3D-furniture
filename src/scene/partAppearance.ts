import type { Part } from '../domain/types'

export function getPartAppearance(part: Pick<Part, 'material'>, selected: boolean) {
  return {
    materialColor: part.material.color,
    emissive: selected ? '#f0a64b' : '#000000',
    emissiveIntensity: selected ? 0.14 : 0,
    edgeColor: '#17120d',
    edgeScale: selected ? 1.004 : 1.002,
    edgeWidth: selected ? 1.4 : 1,
  }
}
