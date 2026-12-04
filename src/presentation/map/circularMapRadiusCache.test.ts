import { describe, expect, it } from 'vitest'
import { buildViewportKey, circularLayoutKey } from './circularMapRadiusCache'

describe('circular map layout cache keys', () => {
  it('keys finished layouts by viewport and lock state', () => {
    expect(circularLayoutKey('radius-key', buildViewportKey(800, 600, 500, false)))
      .toBe('radius-key|viewport=800x600x500x0')
    expect(buildViewportKey(800, 600, 500, true)).toBe('800x600x500x1')
  })
})
