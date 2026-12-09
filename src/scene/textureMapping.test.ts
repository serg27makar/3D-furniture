import { describe, expect, it } from 'vitest'
import { faceTextureRepeats } from './textureMapping'

describe('texture layout', () => {
  it('repeats by physical dimensions on every pair of local faces', () => {
    expect(faceTextureRepeats({ width: 800, height: 18, depth: 400 }, 200)).toEqual([
      [2, 0.09], [2, 0.09], [4, 2], [4, 2], [4, 0.09], [4, 0.09],
    ])
  })
})
