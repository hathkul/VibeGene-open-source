import { actionProfileSync } from '../../domain/actionProfiler'
import { summarizeCircularConceptRadiusSolve, type CircularConceptLayoutMetrics } from '../../domain/circularConceptRouter'
import type { EnzymeCallout } from '../../domain/mapLayout'
import type { featureGapConnectors, FeatureRenderInfo } from './featureRendering'
import type { createCircularMapLayoutHelpers, MapLayoutMode } from './circularMapLayoutHelpers'
import { buildViewportKey, circularLayoutKey } from './circularMapRadiusCache'
import type { RouterClock, RouterProfileEntry } from './circularMapDiagnostics'

export type FeatureCalloutLayoutEntry =
  | {
      kind: 'inner'
      anchor: { x: number; y: number }
      labelPoint: { x: number; y: number }
      /** Where the lumen leader stops, short of the glyph center. */
      leaderEnd: { x: number; y: number }
      labelPath: string
      labelStart: number
      labelEnd: number
      withLine: boolean
    }
  | {
      kind: 'outer'
      callout: EnzymeCallout
      renderLevel: number
    }

export type CircularMapBaseLayouts = {
  featureCallouts: Map<string, FeatureCalloutLayoutEntry>
  /** Body track overrides from outer-label re-pack (applied even if the callout was dropped). */
  featureBodyLevels: Map<string, number>
  /** Segment chosen to carry each feature's label (longest fitting body, else longest). */
  preferredLabelSegmentIds: Set<string>
  /** Multi-segment features whose names fit better on an otherwise-empty gap connector. */
  gapLabelConnectors: Map<string, ReturnType<typeof featureGapConnectors>[number]>
  enzymeCallouts: EnzymeCallout[]
  hasOuterFeatureCallouts: boolean
  mode: MapLayoutMode
  routerInvalid: boolean
  routerComplete: boolean
  routerGeometryViolation?: boolean | null
  profileEntries: RouterProfileEntry[]
  ringCenterX?: number
  ringCenterY?: number
  conceptMetrics?: CircularConceptLayoutMetrics
}

export type CircularMapLayoutCacheEntry = {
  radiusCacheKey: string
  viewportKey: string
  radius: number
  solvedCallouts: {
    cacheKey: string
    radius: number
    outerFeatureInfos: FeatureRenderInfo[]
    conceptFeaturePlanPinned?: boolean
    routed: RoutedCalloutSnapshot
  }
  baseLayouts: CircularMapBaseLayouts
}

export type SolvedCalloutsSnapshot = CircularMapLayoutCacheEntry['solvedCallouts']

export type RoutedCalloutSnapshot = ReturnType<ReturnType<typeof createCircularMapLayoutHelpers>['routableCombinedCallouts']>

/** Inputs for settling the ring radius and outside-feature plan together. */
export type CircularMapRadiusSolveScope = {
  viewportWidth: number
  viewportHeight: number
  mapSize: number
  /** Included in the viewport cache key so a locked minimum does not reuse an unlocked layout. */
  minLocked: boolean
  /** Content and settings key shared with the warm and persisted radius hints. */
  radiusCacheKey: string
  cachedLayout: (key: string) => CircularMapLayoutCacheEntry | undefined
  hardMinRadius: number
  mapLayoutHelpers: ReturnType<typeof createCircularMapLayoutHelpers>
  routerProfileEnabled: boolean
  layoutMapWidth: number
  layoutMapHeight: number
  /** Sequence length used only for the action-profile detail (`N bp`). */
  sequenceLength: number
}

export function resolveCircularMapRadius(
  scope: CircularMapRadiusSolveScope,
  profileClock: RouterClock | null,
  skipLayoutCache = false,
) {
  const {
    viewportWidth, viewportHeight, mapSize, minLocked, radiusCacheKey,
    cachedLayout, hardMinRadius, mapLayoutHelpers, routerProfileEnabled,
    layoutMapWidth, layoutMapHeight, sequenceLength,
  } = scope
  const { featureCalloutPlanAtRadius, routableCombinedCallouts } = mapLayoutHelpers
  return actionProfileSync('circularMapRadius', 'map', () => {
    if (!skipLayoutCache) {
      const viewportKey = buildViewportKey(viewportWidth, viewportHeight, mapSize, minLocked)
      const cachedMapLayout = cachedLayout(circularLayoutKey(radiusCacheKey, viewportKey))
      if (cachedMapLayout) {
        return {
          radius: cachedMapLayout.radius,
          layoutCacheHit: true,
          radiusSearchSnapshot: cachedMapLayout.solvedCallouts,
          radiusProfile: routerProfileEnabled ? [{
            step: 'radius.layoutCacheHit',
            ms: 0,
            details: `resolved=${cachedMapLayout.radius}`,
          }] : [],
        }
      }
    }

    const conceptRadius = Math.hypot(layoutMapWidth, layoutMapHeight)
    const solveStarted = performance.now()
    let routerInvocations = 0
    let routerCallsDurationMs = 0
    let routeRadius = conceptRadius
    let featurePlan = featureCalloutPlanAtRadius(routeRadius)
    let routed = routableCombinedCallouts(featurePlan.outerFeatureInfos, routeRadius, undefined, profileClock)
    const initialConceptMetrics = routed.conceptMetrics
    const initialRingRadius = initialConceptMetrics?.ring.initialRadius ?? conceptRadius
    routerInvocations += 1
    routerCallsDurationMs += routed.conceptMetrics?.timingsMs.total ?? 0
    const evaluations = [{ inputRadius: routeRadius, featurePlan, routed }]
    let conceptFeaturePlanPinned = false
    // Feature eligibility can flip as the radius changes. A repeated input
    // would produce the same candidate, so choose from the cycle we already ran.
    for (let pass = 0; pass < 8; pass += 1) {
      const settledRadius = routed.ringRadius ?? routeRadius
      if (Math.abs(settledRadius - routeRadius) < 0.5) break
      const nextRadius = Math.max(hardMinRadius, settledRadius)
      const cycleStart = evaluations.findIndex(({ inputRadius }) => Math.abs(inputRadius - nextRadius) < 0.5)
      if (cycleStart >= 0) {
        const complete = (route: typeof routed) => route.callouts.length === route.baseSiteCount + route.candidates.length
        const winner = evaluations.slice(cycleStart).toSorted((a, b) =>
          Number(a.routed.strictInvalid) - Number(b.routed.strictInvalid) ||
          Number(complete(b.routed)) - Number(complete(a.routed)) ||
          Number(a.routed.mode !== 'standard') - Number(b.routed.mode !== 'standard') ||
          b.routed.callouts.length - a.routed.callouts.length ||
          (b.routed.ringRadius ?? b.inputRadius) - (a.routed.ringRadius ?? a.inputRadius),
        )[0]!
        routeRadius = winner.inputRadius
        featurePlan = winner.featurePlan
        routed = winner.routed
        conceptFeaturePlanPinned = true
        break
      }
      routeRadius = nextRadius
      featurePlan = featureCalloutPlanAtRadius(routeRadius)
      routed = routableCombinedCallouts(featurePlan.outerFeatureInfos, routeRadius, undefined, profileClock)
      routerInvocations += 1
      routerCallsDurationMs += routed.conceptMetrics?.timingsMs.total ?? 0
      evaluations.push({ inputRadius: routeRadius, featurePlan, routed })
    }
    routeRadius = routed.ringRadius ?? routeRadius
    const solveDurationMs = performance.now() - solveStarted
    if (routed.conceptMetrics) {
      routed = {
        ...routed,
        conceptMetrics: {
          ...routed.conceptMetrics,
          // Stage geometry belongs to the final call. The first probe may
          // have used a different set of labels and therefore a different curve.
          radiusSolve: summarizeCircularConceptRadiusSolve({
            initialRadius: initialRingRadius,
            finalRadius: routeRadius,
            routerInvocations,
            routerCallsDurationMs,
            solveDurationMs,
          }),
        },
      }
    }
    const snapshot = {
      cacheKey: radiusCacheKey,
      radius: routeRadius,
      outerFeatureInfos: featurePlan.outerFeatureInfos,
      conceptFeaturePlanPinned,
      routed,
    }
    return {
      radius: routeRadius,
      layoutCacheHit: false,
      radiusSearchSnapshot: snapshot,
      radiusProfile: routerProfileEnabled ? [{
        step: 'radius.conceptSinglePass',
        ms: 0,
        details: `resolved=${routeRadius} labels=${routed.callouts.length} failed=${routed.strictInvalid ? 1 : 0}`,
      }] : [],
    }
  }, `${sequenceLength} bp`)
}
