import { describe, expect, it } from 'vitest'
import { layoutCircularConceptCalloutsStrict } from '../../domain/circularConceptRouter'
import type { RestrictionSite } from '../../domain/types'
import { resolveCircularMapRadius, type CircularMapRadiusSolveScope } from './circularMapRadiusSolve'

function site(start: number): RestrictionSite {
  return {
    enzyme: {
      name: `E${start}`, notation: '', recognition: '', cutTop: 0, cutBottom: 0,
      type: 'II', overhang: { type: 'blunt', sequence: null, length: 0 }, manufacturers: [], notes: [],
    },
    start, end: start + 1, match: '', cutTop: start, cutBottom: start,
  }
}

describe('concept map radius solve', () => {
  it('stops a radius cycle and keeps its complete in-viewport route and feature plan together', () => {
    const inputs: number[] = []
    const compactFeatures = [{ segmentId: 'compact' }]
    const scrollFeatures = [{ segmentId: 'scroll' }]
    const mockHelpers = {
      featureCalloutPlanAtRadius: (radius: number) => ({ outerFeatureInfos: radius === 160 ? scrollFeatures : compactFeatures }),
      routableCombinedCallouts: (outerFeatureInfos: typeof compactFeatures, radius: number) => {
        inputs.push(radius)
        const scroll = outerFeatureInfos === scrollFeatures
        return {
          callouts: [{}], candidates: outerFeatureInfos.map((info) => ({ info })), baseSiteCount: 0,
          strictInvalid: false, mode: scroll ? 'arcOverflow' : 'standard', ringRadius: scroll ? 317 : 160,
        }
      },
    } as unknown as CircularMapRadiusSolveScope['mapLayoutHelpers']
    const scope: CircularMapRadiusSolveScope = {
      viewportWidth: 800, viewportHeight: 600, mapSize: 600, minLocked: false,
      radiusCacheKey: 'concept-cycle', cachedLayout: () => undefined,
      hardMinRadius: 160,
      mapLayoutHelpers: mockHelpers, routerProfileEnabled: false,
      layoutMapWidth: 800, layoutMapHeight: 600, sequenceLength: 1000,
    }
    const result = resolveCircularMapRadius(scope, null, true)
    expect(inputs).toEqual([1000, 160, 317])
    expect(result.radius).toBe(160)
    expect(result.radiusSearchSnapshot).toMatchObject({
      conceptFeaturePlanPinned: true, outerFeatureInfos: compactFeatures,
      routed: { candidates: [{ info: compactFeatures[0] }], mode: 'standard', ringRadius: 160 },
    })
  })

  it('uses the viewport curve bounds instead of the classic radius ceiling at 2046×1566', () => {
    const radiiEvaluated: number[] = []
    const centerX = 1023
    const centerY = 783
    const mockHelpers = {
      featureCalloutPlanAtRadius: () => ({ outerFeatureInfos: [] }),
      routableCombinedCallouts: (_infos: unknown[], radius: number) => {
        radiiEvaluated.push(radius)
        const routed = layoutCircularConceptCalloutsStrict({
          sites: [site(250)], sequenceLength: 1000, topology: 'circular',
          mapSize: 1566, mapWidth: 2046, mapHeight: 1566,
          center: centerX, centerX, centerY, radius, outerFeatureOffset: 18,
          conceptRingRadiusCeiling: Math.hypot(2046, 1566),
          textHeight: 26,
        })
        return {
          callouts: routed.callouts,
          candidates: [],
          violations: [],
          baseSiteCount: 1,
          packedUsed: false,
          strictInvalid: routed.hasPlacementFailure,
          mode: 'standard' as const,
          ringRadius: routed.ringRadius,
          conceptMetrics: routed.metrics,
        }
      },
    } as unknown as CircularMapRadiusSolveScope['mapLayoutHelpers']
    const scope: CircularMapRadiusSolveScope = {
      viewportWidth: 2046,
      viewportHeight: 1566,
      mapSize: 1566,
      minLocked: false,
      radiusCacheKey: 'concept-realistic-viewport',

      cachedLayout: () => undefined,
      hardMinRadius: 100,
      mapLayoutHelpers: mockHelpers,
      routerProfileEnabled: false,

      layoutMapWidth: 2046,
      layoutMapHeight: 1566,
      sequenceLength: 1000,
    }

    const result = resolveCircularMapRadius(scope, null, true)

    expect(radiiEvaluated[0]).toBeCloseTo(Math.hypot(2046, 1566), 5)
    expect(result.radius).toBeGreaterThan(626)
    const ring = result.radiusSearchSnapshot?.routed.conceptMetrics?.ring
    expect(ring?.centeredRadius).toBeCloseTo(735.4, 1)
    expect(result.radius).toBeGreaterThanOrEqual(ring!.centeredRadius)
    expect(result.radius).toBeCloseTo(ring!.autoRadius, 5)
    expect(result.radiusSearchSnapshot?.routed.conceptMetrics?.initialCurve.radius).toBeCloseTo(757, 1)
    expect(result.radiusSearchSnapshot?.routed.conceptMetrics?.ring.initialRadius).toBeCloseTo(744, 1)
    expect(result.radiusSearchSnapshot?.routed.conceptMetrics?.ringToLabelGap.initialPx).toBeCloseTo(13, 1)
    expect(result.radiusSearchSnapshot?.routed.conceptMetrics?.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(13 - 1e-6)
  })

  it('settles an offset ring against one unoffset geometry ceiling without compounding', () => {
    const inputs: number[] = []
    const ceiling = Math.hypot(800, 600)
    const centerX = 400
    const centerY = 300
    const mockHelpers = {
      featureCalloutPlanAtRadius: () => ({ outerFeatureInfos: [] }),
      routableCombinedCallouts: (_infos: unknown[], radius: number) => {
        inputs.push(radius)
        const routed = layoutCircularConceptCalloutsStrict({
          sites: [site(250)], sequenceLength: 1000, topology: 'circular',
          mapSize: 600, mapWidth: 800, mapHeight: 600,
          center: centerX, centerX, centerY, radius, conceptRingRadiusCeiling: ceiling,
          conceptRingRadiusOffsetPx: -12, outerFeatureOffset: 18,
          textHeight: inputs.length === 1 ? 12 : 24,
        })
        return {
          callouts: routed.callouts,
          candidates: [],
          violations: [],
          baseSiteCount: 1,
          packedUsed: false,
          strictInvalid: routed.hasPlacementFailure,
          mode: 'standard' as const,
          ringRadius: routed.ringRadius,
          conceptMetrics: routed.metrics,
        }
      },
    } as unknown as CircularMapRadiusSolveScope['mapLayoutHelpers']
    const scope: CircularMapRadiusSolveScope = {
      viewportWidth: 800,
      viewportHeight: 600,
      mapSize: 600,
      minLocked: false,
      radiusCacheKey: 'concept-offset-settles-once',

      cachedLayout: () => undefined,
      hardMinRadius: 100,
      mapLayoutHelpers: mockHelpers,
      routerProfileEnabled: false,

      layoutMapWidth: 800,
      layoutMapHeight: 600,
      sequenceLength: 1000,
    }
    const result = resolveCircularMapRadius(scope, null, true)
    expect(inputs.length).toBeGreaterThan(1)
    expect(inputs.length).toBeLessThan(8)
    const metrics = result.radiusSearchSnapshot!.routed.conceptMetrics!
    expect(result.radius).toBeCloseTo(metrics.ring.autoRadius - 12, 5)
    expect(metrics.radiusSolve?.finalRadius).toBeCloseTo(result.radius, 5)
    // A feature-plan change can alter label height during radius settling.
    // The first probe is still in the summary but does not overwrite Step 1.
    expect(metrics.radiusSolve?.initialRadius).toBeCloseTo(275, 5)
    expect(metrics.ring.initialRadius).toBeCloseTo(263, 5)
    expect(metrics.ring.initialRadius).toBe(metrics.stages?.radialInitial.ringRadius)
    expect(metrics.initialCurve.width).toBe(metrics.stages!.radialInitial.axis * 2)
    expect(metrics.ringToLabelGap.initialPx).toBe(metrics.stages?.radialInitial.ringToLabelGapPx)
  })
})
