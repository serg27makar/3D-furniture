import type { Dimensions } from '../domain/types'
import { RepeatWrapping, SRGBColorSpace, type Texture } from 'three'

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

export function configureFaceTexture(map: Texture, [u, v]: [number, number], rotationDeg = 0): Texture {
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  map.colorSpace = SRGBColorSpace
  map.repeat.set(u, v)
  map.center.set(0.5, 0.5)
  map.rotation = -rotationDeg * Math.PI / 180
  map.needsUpdate = true
  return map
}
