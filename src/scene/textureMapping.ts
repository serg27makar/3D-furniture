import type { Dimensions } from '../domain/types'

export function faceTextureRepeats(size: Dimensions, tileMm: number): [number, number][] {
  return [
    [size.depth / tileMm, size.height / tileMm],
    [size.depth / tileMm, size.height / tileMm],
    [size.width / tileMm, size.depth / tileMm],
    [size.width / tileMm, size.depth / tileMm],
    [size.width / tileMm, size.height / tileMm],
    [size.width / tileMm, size.height / tileMm],
  ]
}
