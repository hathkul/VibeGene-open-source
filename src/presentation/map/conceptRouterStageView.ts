import type { CircularConceptLayoutMetrics, CircularConceptStageSnapshot } from '../../domain/circularConceptRouter'
import { translateCircularArcPath } from './circularMapDiagnostics'
import { splitCircularFeatureCallouts } from './circularMapLayoutHelpers'
import type { CircularMapBaseLayouts, CircularMapLayoutCacheEntry } from './circularMapRadiusSolve'

type RoutedConceptLayout = CircularMapLayoutCacheEntry['solvedCallouts']['routed'] & {
  conceptMetrics?: CircularConceptLayoutMetrics
}

export type ConceptRouterStageName = 'radialInitial' | 'overlapCleared' | 'ringSolved' | 'curveNarrowed'

/** Apply a stage from the already-solved route to presentation data without routing again. */
export function applyConceptRouterStageView(
  base: CircularMapBaseLayouts,
  routed: RoutedConceptLayout | null | undefined,
  stageName: ConceptRouterStageName,
  gapPreview?: { stage: CircularConceptStageSnapshot; gap: number },
): CircularMapBaseLayouts {
  const stage = gapPreview?.stage ?? routed?.conceptMetrics?.stages?.[stageName]
  const metrics = base.conceptMetrics ?? routed?.conceptMetrics
  if (!routed || !metrics || !stage) return base

  const split = splitCircularFeatureCallouts(stage.callouts, routed.baseSiteCount, routed.candidates)
  const stageFeatureCallouts = new Map(split.featureCallouts.map(({ info, callout }) => [info.segmentId, callout]))
  const featureCallouts = new Map(base.featureCallouts)
  const dx = stage.ringCenter.x - (base.ringCenterX ?? metrics.center.x)
  const dy = stage.ringCenter.y - (base.ringCenterY ?? metrics.center.y)
  const translate = (point: { x: number; y: number }) => ({ x: point.x + dx, y: point.y + dy })
  featureCallouts.forEach((layout, segmentId) => {
    if (layout.kind === 'outer') {
      const callout = stageFeatureCallouts.get(segmentId)
      if (callout) featureCallouts.set(segmentId, { ...layout, callout })
      else featureCallouts.delete(segmentId)
    } else if (layout.kind === 'inner' && (dx || dy)) {
      featureCallouts.set(segmentId, {
        ...layout,
        anchor: translate(layout.anchor),
        labelPoint: translate(layout.labelPoint),
        leaderEnd: translate(layout.leaderEnd),
        labelPath: translateCircularArcPath(layout.labelPath, dx, dy),
      })
    }
  })

  return {
    ...base,
    enzymeCallouts: split.baseCallouts,
    featureCallouts,
    ringCenterX: stage.ringCenter.x,
    ringCenterY: stage.ringCenter.y,
    routerInvalid: stage.placementFailure || (stageName === 'curveNarrowed' && base.routerInvalid),
    routerComplete: base.routerComplete && stage.callouts.length === routed.baseSiteCount + routed.candidates.length,
    conceptMetrics: {
      ...metrics,
      selectedStage: stageName,
      stages: gapPreview && metrics.stages ? { ...metrics.stages, [stageName]: stage } : metrics.stages,
      ring: {
        ...metrics.ring,
        minimumGapPx: gapPreview?.gap ?? metrics.ring.minimumGapPx,
        finalRadius: stage.ringRadius,
        shrink: metrics.ring.initialRadius - stage.ringRadius,
        finalCenter: stage.ringCenter,
        centerDisplacement: Math.hypot(stage.ringCenter.x - metrics.ring.initialCenter.x, stage.ringCenter.y - metrics.ring.initialCenter.y),
      },
      ringToLabelGap: { ...metrics.ringToLabelGap, finalPx: stage.ringToLabelGapPx },
      curveTransform: {
        ...metrics.curveTransform,
        finalWidth: stage.axis * 2,
        horizontalScale: metrics.initialCurve.width > 0 ? stage.axis * 2 / metrics.initialCurve.width : 1,
        halfWidths: stage.halfWidths,
      },
    },
  }
}
