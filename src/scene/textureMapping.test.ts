import { describe, expect, it } from 'vitest'
import { faceTextureRepeats } from './textureMapping'
import { Texture } from 'three'
import { configureFaceTexture } from './textureMapping'

describe('texture layout', () => {
  it('repeats by physical dimensions on every pair of local faces', () => {
    expect(faceTextureRepeats({ width: 800, height: 18, depth: 400 }, 200)).toEqual([
      [2, 0.09], [2, 0.09], [4, 2], [4, 2], [4, 0.09], [4, 0.09],
    ])
  })

  it('rotates the actual face map around its center by a quarter turn', () => {
    const map = configureFaceTexture(new Texture(), [4, 2], 90)
    expect(map.rotation).toBeCloseTo(-Math.PI / 2)
    expect(map.center.toArray()).toEqual([0.5, 0.5])
    expect(map.repeat.toArray()).toEqual([4, 2])
  })
})
