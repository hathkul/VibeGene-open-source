import { describe, expect, it } from 'vitest'
import { CIRCULAR_LEADER_INK_CLEARANCE_PX } from './conceptLeaderAttachment'
import { CIRCULAR_FEATURE_HALF_WIDTH_PX } from '../../domain/circularMapResponsive'
import { createCircularMapLayoutHelpers, type CircularMapLayoutHelperScope } from './circularMapLayoutHelpers'
import type { FeatureRenderInfo } from './featureRendering'

describe('circular feature label paths', () => {
  it.each([
    { start: 100, end: 250 },
    { start: 400, end: 600 },
  ])('follows the final map center for labels and no-color backdrops ($start–$end)', ({ start, end }) => {
    const helpers = createCircularMapLayoutHelpers({
      record: { sequence: 'A'.repeat(1000), topology: 'circular' },
      centerX: 400,
      centerY: 350,
    } as CircularMapLayoutHelperScope)
    const feature = { start, end } as FeatureRenderInfo
    const center = { x: 325, y: 390 }

    const endpoints = (path: string) => {
      const match = /^M ([\d.-]+) ([\d.-]+) A [\d.-]+ [\d.-]+ 0 \d \d ([\d.-]+) ([\d.-]+)$/.exec(path)
      if (!match) throw new Error(`Unexpected arc path: ${path}`)
      return match.slice(1).map(Number)
    }
    const compareCenters = (original: string, moved: string) => {
      const from = endpoints(original)
      const to = endpoints(moved)
      expect(to[0] - from[0]).toBeCloseTo(-75)
      expect(to[1] - from[1]).toBeCloseTo(40)
      expect(to[2] - from[2]).toBeCloseTo(-75)
      expect(to[3] - from[3]).toBeCloseTo(40)
    }

    compareCenters(helpers.featureLabelArcAtRadius(feature, 280), helpers.featureLabelArcAtRadius(feature, 280, center))
    compareCenters(
      helpers.featureNoColorLabelBackdropArc(feature, 280, 80),
      helpers.featureNoColorLabelBackdropArc(feature, 280, 80, center),
    )
  })

  it('starts an inward feature leader on the inner rim and stops short of the glyphs', () => {
    const fontSize = 12
    const helpers = createCircularMapLayoutHelpers({
      record: { sequence: 'A'.repeat(1000), topology: 'circular' },
      centerX: 500,
      centerY: 500,
      featureTrackStart: 40,
      nominalFeatureTrackGap: 42,
      featureInlineFontSizePx: fontSize,
    } as CircularMapLayoutHelperScope)
    const info = {
      feature: { name: 'lac operator', type: 'misc_feature' },
      start: 100,
      end: 160,
      level: 0,
    } as FeatureRenderInfo
    const track = helpers.featureRadiusAt(0, 400)
    const lined = helpers.featureInnerLabelAtRadius(info, 1, true, 400)
    const radiusOf = (point: { x: number; y: number }) => Math.hypot(point.x - 500, point.y - 500)

    expect(radiusOf(lined.anchor)).toBeCloseTo(track - CIRCULAR_FEATURE_HALF_WIDTH_PX - 1.2)
    expect(radiusOf(lined.leaderEnd)).toBeCloseTo(radiusOf(lined.labelPoint) + fontSize / 2 + 1 + CIRCULAR_LEADER_INK_CLEARANCE_PX)
    expect(radiusOf(lined.leaderEnd)).toBeLessThan(radiusOf(lined.anchor))

    const tucked = helpers.featureInnerLabelAtRadius(info, 0.5, false, 400)
    expect(radiusOf(tucked.anchor)).toBeCloseTo(track)
  })

  it('sends an inward leader outside when it would cross a neighboring label', () => {
    const feature = (id: string, name: string, start: number, end: number) => ({
      feature: {
        id,
        name,
        type: 'promoter',
        locations: [{ start, end, strand: 'forward' }],
      },
      segmentId: id,
      start,
      end,
      strand: 'forward',
      level: 0,
      isFeatureStart: true,
      isFeatureEnd: true,
    }) as FeatureRenderInfo
    const helpers = createCircularMapLayoutHelpers({
      record: { sequence: 'A'.repeat(1000), topology: 'circular' },
      centerX: 500,
      centerY: 500,
      featureTrackStart: 40,
      nominalFeatureTrackGap: 42,
      featureInlineFontSizePx: 12,
      allowOuterFeatureLabels: true,
      displaySettings: { features: { labelsVisible: true } },
      responsiveMapPolicy: { shortSide: 1400, featureLevelLimit: 8 },
      renderedFeatures: [
        feature('near-a', 'T7 promoter', 200, 212),
        feature('near-b', 'lac operator', 214, 226),
        feature('far-a', 'T7 promoter', 500, 512),
        feature('far-b', 'lac operator', 700, 712),
      ],
    } as CircularMapLayoutHelperScope)

    const plan = helpers.featureCalloutPlanAtRadius(400)
    const nearA = plan.layouts.get('near-a')
    const nearB = plan.layouts.get('near-b')
    const farA = plan.layouts.get('far-a')
    const farB = plan.layouts.get('far-b')

    expect(nearA?.kind).toBe('inner')
    expect(nearB).toBeUndefined()
    expect(plan.outerFeatureInfos.map((info) => info.segmentId)).toContain('near-b')
    expect(farA?.kind).toBe('inner')
    expect(farB?.kind).toBe('inner')
    expect(plan.outerFeatureInfos.map((info) => info.segmentId)).not.toContain('far-a')
    expect(plan.outerFeatureInfos.map((info) => info.segmentId)).not.toContain('far-b')
  })
})
