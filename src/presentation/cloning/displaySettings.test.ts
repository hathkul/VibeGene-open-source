import { describe, expect, it } from 'vitest'
import { mergeDisplaySettingsFromProject } from './displaySettings'

describe('mergeDisplaySettingsFromProject circular routing migration', () => {
  it('drops legacy router settings while retaining concept controls and label budgets', () => {
    const merged = mergeDisplaySettingsFromProject({
      labelRouting: {
        labelCurveShape: 'ellipse',
        concept: { maxTurn: 70, minGap: 34 },
        maxEnzymeSiteLabels: 80,
        ellipticHorizontalGapPx: 120,
        ellipticVerticalGapPx: 160,
        ellipticRaySlideEnabled: true,
        ellipticRadialImplodeEnabled: true,
        ellipticRingGap: 18,
        arcHorizontalGapPx: 72,
        arcUpperTipAngleDegrees: 135,
      },
    }, 'circular')

    expect(merged.labelRouting).toMatchObject({
      concept: { maxTurn: 70, minGap: 34 },
      maxEnzymeSiteLabels: 80,
    })
    for (const legacyKey of [
      'labelCurveShape',
      'ellipticRingGap',
      'arcHorizontalGapPx',
      'arcUpperTipAngleDegrees',
      'ellipticHorizontalGapPx',
      'ellipticVerticalGapPx',
      'ellipticRaySlideEnabled',
      'ellipticRadialImplodeEnabled',
    ]) {
      expect(legacyKey in merged.labelRouting).toBe(false)
    }
  })
})
