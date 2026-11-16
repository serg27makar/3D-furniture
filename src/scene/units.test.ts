import { describe, expect, it } from 'vitest'
import { millimetersToSceneUnits } from './units'

describe('millimetersToSceneUnits', () => {
  it('maps one meter to one scene unit without losing proportions', () => {
    expect(millimetersToSceneUnits(1000)).toBe(1)
    expect(millimetersToSceneUnits(420)).toBe(0.42)
  })
})
