import { describe, expect, it } from 'vitest'
import { validateDimensions } from './validation'

describe('validateDimensions', () => {
  it('accepts positive finite millimeter dimensions', () => {
    expect(validateDimensions({ width: 800, height: 900, depth: 420 })).toEqual({ ok: true })
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects an invalid width of %s without accepting the document',
    (width) => {
      const result = validateDimensions({ width, height: 900, depth: 420 })
      expect(result.ok).toBe(false)
    },
  )
})
