import { describe, expect, it } from 'vitest'
import {
  circularFeatureLevelLimit,
  circularMapTitleFitsInsideRing,
  stableCircularScrollportHeight,
} from './circularMapResponsive'

describe('stable circular scrollport height', () => {
  it('uses the same height whether a horizontal scrollbar is present or not', () => {
    const common = { offsetWidth: 852, clientWidth: 837, offsetHeight: 670, horizontalBorders: 0, verticalBorders: 0 }
    expect(stableCircularScrollportHeight({ ...common, clientHeight: 655 })).toBe(655)
    expect(stableCircularScrollportHeight({ ...common, clientHeight: 670 })).toBe(655)
  })

  it('does not invent a gutter with overlay scrollbars and accounts for borders', () => {
    expect(stableCircularScrollportHeight({ offsetWidth: 802, clientWidth: 800, offsetHeight: 602,
      clientHeight: 600, horizontalBorders: 2, verticalBorders: 2 })).toBe(600)
  })
})

describe('circular feature rows and title placement', () => {
  it('uses the tighter viewport/radius row limit', () => {
    // Dialog-sized panes (~500px) still get enough rings to avoid stacking
    // every overlapping feature on the outer track.
    expect(circularFeatureLevelLimit(500, 300)).toBe(2)
    expect(circularFeatureLevelLimit(900, 160)).toBe(2)
    expect(circularFeatureLevelLimit(900, 280)).toBe(4)
    expect(circularFeatureLevelLimit(300, 100)).toBe(1)
  })

  it('moves the title out when the clear disk is too small', () => {
    expect(
      circularMapTitleFitsInsideRing({
        innerContentRadius: 40,
        titleWidth: 200,
      }),
    ).toBe(false)
  })

  it('keeps the title centered while the ring is unchanged (independent of viewport height)', () => {
    // Same ring / feature rows => same innerContentRadius => same decision regardless of window height.
    const decision = () =>
      circularMapTitleFitsInsideRing({ innerContentRadius: 180, titleWidth: 300 })
    expect(decision()).toBe(true)
    expect(decision()).toBe(true)
  })

  it('uses the clear diameter for title fit', () => {
    expect(
      circularMapTitleFitsInsideRing({
        innerContentRadius: 176,
        titleWidth: 300,
      }),
    ).toBe(true)
    expect(
      circularMapTitleFitsInsideRing({
        innerContentRadius: 176,
        titleWidth: 340,
      }),
    ).toBe(false)
  })
})
