import { describe, expect, it } from 'vitest'
import { layoutCircularConceptCalloutsStrict, prepareConceptGapPreview } from '../../domain/circularConceptRouter'
import type { RestrictionSite } from '../../domain/types'
import { applyConceptRouterStageView } from './conceptRouterStageView'
import type { CircularMapBaseLayouts, CircularMapLayoutCacheEntry } from './circularMapRadiusSolve'

function site(start: number, name: string): RestrictionSite {
  return {
    enzyme: {
      name, notation: '', recognition: '', cutTop: 0, cutBottom: 0,
      type: 'II', overhang: { type: 'blunt', sequence: null, length: 0 }, manufacturers: [], notes: [],
    },
    start, end: start + 1, match: '', cutTop: start, cutBottom: start,
  }
}

function bendDegrees(callout: { anchor: { x: number; y: number }; elbow: { x: number; y: number }; connectorEnd: { x: number; y: number } }) {
  const incoming = { x: callout.anchor.x - callout.elbow.x, y: callout.anchor.y - callout.elbow.y }
  const outgoing = { x: callout.connectorEnd.x - callout.elbow.x, y: callout.connectorEnd.y - callout.elbow.y }
  return Math.acos(Math.max(-1, Math.min(1,
    (incoming.x * outgoing.x + incoming.y * outgoing.y) /
      (Math.hypot(incoming.x, incoming.y) * Math.hypot(outgoing.x, outgoing.y)),
  ))) * 180 / Math.PI
}

describe('applyConceptRouterStageView', () => {
  it('projects offset ring and narrowed curve geometry into the rendered stage layout', () => {
    const centerX = 400
    const centerY = 300
    const routedResult = layoutCircularConceptCalloutsStrict({
      sites: [site(250, '3h'), site(750, '9h')], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX, centerY,
      radius: 280, outerFeatureOffset: 18, conceptRingRadiusOffsetPx: -12,
      labelForSite: (item) => item.enzyme.name, labelWidthForSite: () => 48,
    })
    const routed = {
      callouts: routedResult.callouts,
      candidates: [],
      baseSiteCount: 2,
      conceptMetrics: routedResult.metrics,
    } as unknown as CircularMapLayoutCacheEntry['solvedCallouts']['routed']
    const base = {
      featureCallouts: new Map(), featureBodyLevels: new Map(), preferredLabelSegmentIds: new Set(), gapLabelConnectors: new Map(),
      enzymeCallouts: routedResult.callouts, hasOuterFeatureCallouts: false,
      mode: 'standard', routerInvalid: routedResult.hasPlacementFailure, routerComplete: true, profileEntries: [],
      conceptMetrics: routedResult.metrics,
    } as unknown as CircularMapBaseLayouts

    const displayed = applyConceptRouterStageView(base, routed, 'curveNarrowed')
    const stage = routedResult.metrics.stages!.curveNarrowed
    expect(stage.axis).toBeLessThan(routedResult.metrics.stages!.ringSolved.axis)
    expect(displayed.conceptMetrics?.ring.finalRadius).toBe(stage.ringRadius)
    expect(displayed.conceptMetrics?.curveTransform.finalWidth).toBe(stage.axis * 2)
    expect(displayed.conceptMetrics?.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(13 - 1e-6)
    expect(displayed.enzymeCallouts).toHaveLength(2)
    for (const callout of displayed.enzymeCallouts) {
      expect(Math.hypot(callout.anchor.x - centerX, callout.anchor.y - centerY)).toBeCloseTo(stage.ringRadius + 3, 4)
      expect(Math.hypot(callout.elbow.x - callout.anchor.x, callout.elbow.y - callout.anchor.y)).toBeCloseTo(18.6, 3)
    }
    for (const callout of displayed.enzymeCallouts) {
      expect(callout.connectorEnd.x).toBeCloseTo(centerX + (callout.site.start === 250 ? 1 : -1) * stage.axis, 5)
    }
  })

  it('keeps the ring-solved layout when no collision-free width exists', () => {
    const centerX = 400
    const centerY = 300
    const existingCollision = {
      site: site(500, 'existing'), index: 1, label: 'existing',
      anchor: { x: 400, y: 575 }, elbow: { x: 400, y: 556.4 },
      connectorEnd: { x: 700, y: 300 }, x: 700, y: 300, textAnchor: 'start',
      box: { left: 680, right: 760, top: 294, bottom: 306 }, segments: [],
    }
    const routedResult = layoutCircularConceptCalloutsStrict({
      sites: [site(250, '3h')], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX, centerY,
      radius: 280, outerFeatureOffset: 18, conceptRingRadiusOffsetPx: -12,
      labelForSite: () => 'enzyme', labelWidthForSite: () => 48,
      initialPlaced: [existingCollision as never],
    })
    const ringSolved = routedResult.metrics.stages!.ringSolved
    const curveNarrowed = routedResult.metrics.stages!.curveNarrowed
    expect(ringSolved.violations).toContain('leader or label collision')
    expect(curveNarrowed.axis).toBe(ringSolved.axis)
    expect(curveNarrowed.violations).toContain('leader or label collision')
    expect(curveNarrowed.violations).not.toContain('ring to curve gap below minimum')
    expect(curveNarrowed.violations).not.toContain('leader inside bend below configured minimum')
  })

  it('keeps the ring-solved layout when candidate widths collide', () => {
    const external = (name: string, left: number, right: number) => ({
      site: site(name === 'old' ? 501 : 502, name), index: name === 'old' ? 1 : 2, label: name,
      anchor: { x: 400, y: 575 }, elbow: { x: 400, y: 556.4 },
      connectorEnd: { x: 700, y: 300 }, x: 700, y: 300, textAnchor: 'start',
      box: { left, right, top: 302, bottom: 304 }, segments: [],
    })
    const routed = layoutCircularConceptCalloutsStrict({
      sites: [site(250, '3h')], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX: 400, centerY: 300,
      radius: 280, outerFeatureOffset: 18, conceptRingRadiusOffsetPx: -12,
      labelForSite: () => 'enzyme', labelWidthForSite: () => 48,
      initialPlaced: [external('old', 730, 740), external('new', 680, 685)] as never,
    })
    const stages = routed.metrics.stages!
    expect(stages.ringSolved.violations).toContain('leader or label collision')
    expect(stages.curveNarrowed.axis).toBe(stages.ringSolved.axis)
    expect(stages.curveNarrowed.callouts).toEqual(stages.ringSolved.callouts)
  })

  it('does not worsen a bend that already violates the configured minimum', () => {
    const routed = layoutCircularConceptCalloutsStrict({
      sites: [site(0, '12h')], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX: 400, centerY: 300,
      radius: 280, outerFeatureOffset: 18, conceptRingRadiusOffsetPx: 12,
      labelForSite: () => 'enzyme', labelWidthForSite: () => 48,
    })
    const stages = routed.metrics.stages!
    expect(stages.ringSolved.violations).toContain('leader inside bend below configured minimum')
    expect(bendDegrees(stages.curveNarrowed.callouts[0]!)).toBeGreaterThanOrEqual(
      bendDegrees(stages.ringSolved.callouts[0]!) - 1e-6,
    )
  })

  it('projects one solved stage onto enzyme and feature labels without changing the routed source', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250, 'E1'), site(251, 'Feature')], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX: 400, centerY: 300,
      radius: 280, outerFeatureOffset: 18, labelForSite: (item) => item.enzyme.name,
      labelWidthForSite: () => 120,
    })
    const canonicalCallouts = result.callouts
    const routed = {
      callouts: canonicalCallouts,
      candidates: [{ info: { segmentId: 'feature-1' } }, { info: { segmentId: 'feature-2' } }],
      baseSiteCount: 1,
      conceptMetrics: result.metrics,
    } as unknown as CircularMapLayoutCacheEntry['solvedCallouts']['routed']
    const base = {
      featureCallouts: new Map([
        ['feature-1', { kind: 'outer', callout: canonicalCallouts[1]!, renderLevel: 0 }],
        ['badge-from-another-route', { kind: 'outer', callout: canonicalCallouts[0]!, renderLevel: 0 }],
      ]),
      featureBodyLevels: new Map(), preferredLabelSegmentIds: new Set(), gapLabelConnectors: new Map(),
      enzymeCallouts: [canonicalCallouts[0]!], hasOuterFeatureCallouts: true,
      mode: 'standard', routerInvalid: false, routerComplete: true, profileEntries: [],
      conceptMetrics: result.metrics,
    } as unknown as CircularMapBaseLayouts
    const displayed = applyConceptRouterStageView(base, routed, 'radialInitial')
    const initial = result.metrics.stages!.radialInitial
    expect(displayed.enzymeCallouts).toEqual([initial.callouts[0]])
    const feature = displayed.featureCallouts.get('feature-1')
    expect(feature?.kind).toBe('outer')
    expect(feature?.kind === 'outer' && feature.callout).toEqual(initial.callouts[1])
    expect(displayed.featureCallouts.has('badge-from-another-route')).toBe(false)
    expect(displayed.conceptMetrics?.selectedStage).toBe('radialInitial')
    expect(displayed.conceptMetrics?.ring.finalRadius).toBe(initial.ringRadius)
    expect(routed.callouts).toBe(canonicalCallouts)
  })

  it('previews tighter clearance with a smaller ring and the same label positions', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(0, '12h'), site(500, '6h')], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerY: 300,
      radius: 280, outerFeatureOffset: 18, labelWidthForSite: () => 48,
    })
    const stage = result.metrics.stages!.curveNarrowed
    const preview = prepareConceptGapPreview(stage, result.metrics.layoutDimensions, 90, 13)!
    expect(preview(13).ringRadius).toBeCloseTo(stage.ringRadius)
    const tighter = preview(50)
    expect(tighter.ringRadius).toBeLessThan(stage.ringRadius)
    expect(tighter.ringToLabelGapPx).toBeGreaterThanOrEqual(50 - 1e-6)
    expect(tighter.ringCenter).toBe(stage.ringCenter)
    expect(tighter.callouts.map((callout) => callout.box)).toEqual(stage.callouts.map((callout) => callout.box))
    for (const callout of tighter.callouts) {
      expect(Math.hypot(callout.anchor.x - stage.ringCenter.x, callout.anchor.y - stage.ringCenter.y)).toBeCloseTo(tighter.ringRadius + 3)
    }
  })
})
