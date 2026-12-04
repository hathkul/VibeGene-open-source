import { describe, expect, it } from 'vitest'
import { layoutCircularConceptCalloutsStrict, summarizeCircularConceptRadiusSolve } from './circularConceptRouter'
import { boxIntersectsFeatureRing, boxesOverlap, hasNonAcuteBend, hasNonBoundsLayoutViolations } from './mapLayout'
import { circularMapAngle } from './circularMapGeometry'
import type { RestrictionSite } from './types'

function site(start: number): RestrictionSite {
  return {
    enzyme: {
      name: `E${start}`, notation: '', recognition: '', cutTop: 0, cutBottom: 0,
      type: 'II', overhang: { type: 'blunt', sequence: null, length: 0 }, manufacturers: [], notes: [],
    },
    start, end: start + 1, match: '', cutTop: start, cutBottom: start,
  }
}

describe('layoutCircularConceptCalloutsStrict', () => {
  it('keeps a clear map at the radius floor when the viewport can fit sharper bends', () => {
    const input = {
      sites: Array.from({ length: 8 }, (_, index) => site(125 + index)), sequenceLength: 1000,
      topology: 'circular' as const, mapSize: 600, mapWidth: 800, mapHeight: 600,
      center: 400, centerY: 300, radius: 1000, outerFeatureOffset: 18,
      textHeight: 18, labelWidthForSite: () => 55, leaderMinInteriorDegrees: 160,
      conceptMinimumRingRadiusPx: 160, conceptRingRadiusOffsetPx: -240,
    }
    const result = layoutCircularConceptCalloutsStrict(input)
    expect(result.ringRadius).toBe(160)
    expect(result.metrics.bendTargetRelaxed).toBe(true)
    expect(result.overflowMode).toBeUndefined()
    expect(result.callouts).toHaveLength(input.sites.length)
    expect(result.callouts.some(({ anchor, elbow, connectorEnd }) =>
      !hasNonAcuteBend(anchor, elbow, connectorEnd, input.leaderMinInteriorDegrees))).toBe(true)
    expect(result.metrics.stages!.curveNarrowed.violations).toEqual([])
    expect(hasNonBoundsLayoutViolations(result.callouts, {
      ...input, radius: result.ringRadius, centerX: result.ringCenter.x, centerY: result.ringCenter.y, leaderMinInteriorDegrees: 0,
    })).toBe(false)
  })

  it('reports failed packing on the original canvas when no tested extension fits', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: Array.from({ length: 140 }, (_, index) => site(125 + index % 27)), sequenceLength: 1000,
      topology: 'circular', mapSize: 500, mapWidth: 700, mapHeight: 500,
      center: 350, centerY: 250, radius: 860, outerFeatureOffset: 18,
      textHeight: 18, labelWidthForSite: () => 55, leaderMinInteriorDegrees: 165,
      conceptMinimumRingRadiusPx: 160,
    })
    expect(result.ringRadius).toBeGreaterThanOrEqual(160)
    expect(result.hasPlacementFailure).toBe(true)
    expect(result.metrics.layoutDimensions).toEqual({ width: 700, height: 500 })
    expect(result.metrics.stages!.curveNarrowed.violations).toContain('no valid label placement found during packing')
  })

  it.each([0, 500])('extends only the crowded pole at %i and preserves the sparse half', (pole) => {
    const starts = [...Array.from({ length: 25 }, (_, index) => pole + 100 + index * 2), (pole + 580) % 1000]
    const input = {
      sites: starts.map(site), sequenceLength: 1000, topology: 'circular' as const, mapSize: 500,
      mapWidth: 800, mapHeight: 500, center: 400, centerY: 250, radius: 940,
      outerFeatureOffset: 18, textHeight: 18, labelWidthForSite: () => 55,
      leaderMinInteriorDegrees: 115, conceptMinimumRingRadiusPx: 160, conceptRingRadiusOffsetPx: 120,
    }
    const result = layoutCircularConceptCalloutsStrict(input)
    const metrics = result.metrics
    const { radialInitial, overlapCleared, ringSolved, curveNarrowed } = metrics.stages!
    expect(result.overflowMode).toBe(true)
    expect(metrics.referenceRadiusLocked).toBe(true)
    expect(metrics.layoutDimensions.width).toBe(800)
    expect(metrics.poleStretchPx?.[pole === 0 ? 'upper' : 'lower']).toBeGreaterThan(0)
    expect(metrics.poleStretchPx?.[pole === 0 ? 'lower' : 'upper']).toBe(0)
    expect(pole === 0 ? metrics.poles.bottom - metrics.center.y : metrics.center.y - metrics.poles.top).toBe(232)
    expect(overlapCleared.callouts.at(-1)?.connectorEnd.y).toBeCloseTo(radialInitial.callouts.at(-1)!.connectorEnd.y, 8)
    for (const stage of [overlapCleared, ringSolved, curveNarrowed]) {
      expect(stage.callouts).toHaveLength(starts.length)
      expect(stage.violations).toEqual([])
      expect(stage.ringRadius).toBe(160)
    }
    expect(hasNonBoundsLayoutViolations(result.callouts, {
      ...input, radius: result.ringRadius, centerX: result.ringCenter.x, centerY: result.ringCenter.y,
      leaderMinInteriorDegrees: result.metrics.bendTargetRelaxed ? 0 : input.leaderMinInteriorDegrees,
    })).toBe(false)
  })

  it.each([
    { width: 800, height: 600, count: 7, overflow: false, wide: false },
    { width: 800, height: 500, count: 24, overflow: true, wide: false },
    { width: 315, height: 700, count: 9, overflow: true, wide: true },
  ])('keeps the 160 px floor and clears $count clustered labels at $width × $height', ({ width, height, count, overflow, wide }) => {
    const starts = Array.from({ length: count }, (_, index) => 100 + index * 2)
    const result = layoutCircularConceptCalloutsStrict({
      sites: starts.map(site), sequenceLength: 1000, topology: 'circular', mapSize: height,
      mapWidth: width, mapHeight: height, center: width / 2, centerY: height / 2,
      radius: Math.hypot(width, height), outerFeatureOffset: 18, textHeight: 18, labelWidthForSite: () => 55,
      leaderMinInteriorDegrees: 115, conceptMinimumRingRadiusPx: 160, conceptRingRadiusOffsetPx: -240,
    })
    const { overlapCleared, ringSolved, curveNarrowed } = result.metrics.stages!
    expect(result.overflowMode === true).toBe(overflow)
    expect(result.metrics.layoutDimensions.width > width).toBe(wide)
    expect(result.metrics.layoutDimensions.height > height).toBe(overflow)
    expect(result.metrics.overlapCountAfterPacking).toBe(0)
    expect(result.ringRadius).toBe(160)
    for (const stage of [overlapCleared, ringSolved, curveNarrowed]) {
      expect(stage.ringRadius).toBeGreaterThanOrEqual(160)
      expect(stage.callouts).toHaveLength(count)
      expect(stage.violations).toEqual([])
    }
    expect(curveNarrowed.ringCenter).toEqual(ringSolved.ringCenter)
    expect(curveNarrowed.ringRadius).toBe(ringSolved.ringRadius)
  })

  it.each([25, -25])('narrows the half farther from a ring shifted by %i px', (offset) => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [125, 375, 625, 875].map(site), sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 920, mapHeight: 600, center: 460, centerY: 300,
      radius: 200, outerFeatureOffset: 18, textHeight: 18, labelWidthForSite: () => 65,
      conceptRingCenterOffsetX: offset,
    })
    const { ringSolved, curveNarrowed } = result.metrics.stages!
    const widths = curveNarrowed.halfWidths!
    const { center, initialCurve } = result.metrics
    expect(widths).toBeDefined()
    expect(Math.sign(widths.right - widths.left)).toBe(Math.sign(offset))
    expect(curveNarrowed.ringCenter).toEqual(ringSolved.ringCenter)
    expect(curveNarrowed.ringRadius).toBe(ringSolved.ringRadius)
    expect(curveNarrowed.violations).toEqual([])
    expect(curveNarrowed.ringToLabelGapPx).toBeGreaterThanOrEqual(13 - 1e-6)
    expect(result.metrics.curveTransform.finalWidth).toBeCloseTo(widths.left + widths.right)
    for (const { connectorEnd, textAnchor } of curveNarrowed.callouts) {
      const y = (connectorEnd.y - center.y) / initialCurve.radius
      const axis = textAnchor === 'start' ? widths.right : -widths.left
      expect(connectorEnd.x).toBeCloseTo(center.x + axis * Math.sqrt(1 - y * y), 7)
    }
  })

  it('summarizes shrink and timing across repeated radius-settling invocations', () => {
    const passes = [18, 14, 12]
    const summary = summarizeCircularConceptRadiusSolve({
      initialRadius: 280,
      finalRadius: 230,
      routerInvocations: passes.length,
      routerCallsDurationMs: passes.reduce((total, value) => total + value, 0),
      solveDurationMs: 58,
    })
    expect(summary).toEqual({
      initialRadius: 280,
      finalRadius: 230,
      shrink: 50,
      routerInvocations: 3,
      routerCallsDurationMs: 44,
      solveDurationMs: 58,
    })
  })

  it('reports measurements and timings from the route it produced', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250), site(251)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 280, outerFeatureOffset: 18,
    })
    const { metrics } = result
    expect(metrics.layoutDimensions).toEqual({ width: 800, height: 600 })
    expect(metrics.poles).toEqual({ top: 12, bottom: 588 })
    expect(metrics.initialCurve.radius).toBe(288)
    expect(metrics.ring.initialRadius).toBeCloseTo(275, 1)
    expect(metrics.ring.finalRadius).toBe(result.ringRadius)
    expect(metrics.ringToLabelGap.initialPx).toBeCloseTo(13, 3)
    expect(metrics.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(13 - 1e-6)
    expect(metrics.ring.shrink).toBeCloseTo(metrics.ring.initialRadius - result.ringRadius)
    expect(metrics.overlapCountAfterPacking).toBeLessThanOrEqual(metrics.overlapCountBeforePacking)
    expect(metrics.angularDisplacementDegrees.maximum).toBeGreaterThan(0)
    expect(metrics.curveTransform.finalWidth).toBeGreaterThan(0)
    expect(metrics.timingsMs.total).toBeGreaterThanOrEqual(metrics.timingsMs.packing)
    expect(metrics.timingsMs.ringCalculation).toBeGreaterThanOrEqual(0)
    expect(metrics.timingsMs.validation).toBeGreaterThanOrEqual(0)
    expect(metrics.timingsMs.squeeze).toBeGreaterThanOrEqual(0)
    expect(
      metrics.timingsMs.setup + metrics.timingsMs.packing + metrics.timingsMs.ringCalculation +
      metrics.timingsMs.validation + metrics.timingsMs.squeeze,
    ).toBeLessThanOrEqual(metrics.timingsMs.total + 0.1)
    expect(metrics.centerOptimization).toBe('optimized')
    expect(metrics.stages?.radialInitial.callouts).toHaveLength(2)
    expect(metrics.stages?.overlapCleared.callouts).toHaveLength(2)
    expect(metrics.stages?.ringSolved.callouts).toHaveLength(2)
    expect(metrics.stages?.curveNarrowed.callouts).toHaveLength(2)
    expect(metrics.stages?.radialInitial.ringRadius).toBe(metrics.ring.initialRadius)
    expect(metrics.stages?.ringSolved.ringRadius).toBe(metrics.ring.finalRadius)
    expect(metrics.stages?.curveNarrowed.axis).toBeCloseTo(metrics.curveTransform.finalWidth / 2)
  })

  it('starts on a circle sized by the portrait viewport and the equatorial label', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(0), site(250), site(500)], sequenceLength: 1000, topology: 'circular',
      mapWidth: 360, mapHeight: 800, mapSize: 800, centerX: 180, centerY: 400, center: 180,
      radius: 300, outerFeatureOffset: 18, labelPadding: 0,
      labelWidthForSite: (labelSite) => labelSite.start === 250 ? 40 : 170,
    })
    const { metrics } = result
    const { radialInitial } = metrics.stages!
    // The 170 px pole labels fit at center X. The 40 px equatorial label
    // leaves 139 px for the horizontal radius after the one-pixel edge inset.
    expect(metrics.initialCurve).toEqual({ width: 278, height: 278, radius: 139 })
    expect(metrics.poles).toEqual({ top: 261, bottom: 539 })
    expect(radialInitial.callouts.map(({ connectorEnd }) => connectorEnd.y)).toEqual([261, 400, 539])
    expect(radialInitial.callouts.every(({ box }) => box.left >= 1 && box.right <= 359)).toBe(true)
    expect(metrics.curveTransform.height).toBe(278)
    expect(result.hasPlacementFailure).toBe(false)
  })

  it('uses the horizontal projection of an oblique radial label at the viewport edge', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(594)], sequenceLength: 1000, topology: 'circular',
      mapWidth: 343, mapHeight: 800, mapSize: 800, center: 171.5, centerY: 400,
      radius: 100, outerFeatureOffset: 18, labelPadding: 0, labelWidthForSite: () => 79,
    })
    const stage = result.metrics.stages!.radialInitial
    const direction = circularMapAngle(594, 1000, 'circular')
    expect(stage.axis).toBeCloseTo((171.5 - 79 - 1) / Math.abs(Math.cos(direction)), 8)
    expect(stage.callouts[0]!.box.left).toBeCloseTo(1, 8)
    expect(stage.placementFailure).toBe(false)
  })

  it('keeps the pole fixed and lets nearby labels slide on the narrower ellipse', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(0), site(12)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 100, outerFeatureOffset: 18,
      labelForSite: () => 'x', labelWidthForSite: () => 8, textHeight: 30,
    })
    expect(result.callouts).toHaveLength(2)
    const [left, right] = result.callouts
    expect(boxesOverlap(left!.box, right!.box)).toBe(false)
    expect(result.hasPlacementFailure).toBe(false)
    expect(result.metrics.poles).toEqual({ top: 30, bottom: 570 })
    expect(left!.connectorEnd.y).toBeCloseTo(30, 5)
    expect(right!.connectorEnd.y).toBeGreaterThan(left!.connectorEnd.y)
    expect(result.metrics.curveTransform.horizontalScale).toBeLessThan(1)
    expect(result.metrics.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(13 - 1e-6)
    expect(result.callouts.every((callout) => hasNonAcuteBend(callout.anchor, callout.elbow, callout.connectorEnd))).toBe(true)
  })

  it('narrows pDemo-like equator labels without closing polar label clearance', () => {
    // EcoRI, NheI and BmtI are clustered at pDemo's origin, with sites on both sides.
    const sites = [0, 6, 6, 11, 280, 299, 302, 857, 860, 869, 1063, 1069].map(site)
    const routeAtOffset = (conceptRingRadiusOffsetPx: number) => layoutCircularConceptCalloutsStrict({
      sites, sequenceLength: 1134, topology: 'circular',
      mapSize: 1536, mapWidth: 2568, mapHeight: 1536,
      center: 1284, centerX: 1284, centerY: 768, radius: 2000,
      conceptRingRadiusOffsetPx, outerFeatureOffset: 18,
      labelForSite: () => 'Restriction enzyme', labelWidthForSite: () => 70, textHeight: 16,
    })
    const offsets = [-60, -120, -180, -204, -216, -228, -240]
    const offsetRoutes = offsets.map(routeAtOffset)
    for (const [index, route] of offsetRoutes.entries()) {
      expect(route.hasPlacementFailure).toBe(false)
      expect(route.metrics.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(13 - 1e-6)
      if (index > 0) expect(route.ringRadius).toBeLessThan(offsetRoutes[index - 1]!.ringRadius)
    }
    const result = offsetRoutes.at(-1)!
    const before = result.metrics.stages!.ringSolved
    const after = result.metrics.stages!.curveNarrowed
    expect(result.hasPlacementFailure).toBe(false)
    expect(before.axis - after.axis).toBeGreaterThan(150)
    expect(after.ringRadius).toBe(before.ringRadius)
    for (const [index, callout] of after.callouts.entries()) {
      const source = before.callouts[index]!
      expect(callout.anchor).toEqual(source.anchor)
      expect(callout.elbow).toEqual(source.elbow)
      expect(callout.box.right - callout.box.left).toBeCloseTo(source.box.right - source.box.left)
      expect(callout.box.bottom - callout.box.top).toBeCloseTo(source.box.bottom - source.box.top)
    }
    expect(after.callouts.some((callout, index) => Math.abs(callout.connectorEnd.y - before.callouts[index]!.connectorEnd.y) > 1)).toBe(true)
    expect(after.callouts.every((callout, index) =>
      after.callouts.slice(index + 1).every((other) => !boxesOverlap(callout.box, other.box)),
    )).toBe(true)
    expect(after.callouts.every((callout) => hasNonAcuteBend(callout.anchor, callout.elbow, callout.connectorEnd))).toBe(true)
  })

  it('starts 13 px from the radial label, then applies the fixed radial stub clearance', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 300, outerFeatureOffset: 18,
    })
    const callout = result.callouts[0]!
    const curveDistance = Math.hypot(callout.connectorEnd.x - result.ringCenter.x, callout.connectorEnd.y - result.ringCenter.y)
    const realizedGap = curveDistance - result.ringRadius

    expect(result.hasPlacementFailure).toBe(false)
    expect(result.metrics.ring.initialRadius).toBeCloseTo(275, 3)
    expect(result.metrics.ringToLabelGap.initialPx).toBeCloseTo(13, 3)
    expect(result.ringRadius).toBeGreaterThanOrEqual(266.4 - 1e-6)
    expect(realizedGap).toBeGreaterThanOrEqual(21.6 - 1e-6)
    expect(Math.hypot(callout.elbow.x - callout.anchor.x, callout.elbow.y - callout.anchor.y)).toBeCloseTo(18.6, 3)
  })

  it('optimizes and offsets the ring center while retaining the fixed curve and true minimum clearance', () => {
    const base = {
      sites: [site(250)], sequenceLength: 1000, topology: 'circular' as const,
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 300, outerFeatureOffset: 18, conceptMinRingGapPx: 25,
    }
    const auto = layoutCircularConceptCalloutsStrict(base)
    const moved = layoutCircularConceptCalloutsStrict({ ...base, conceptRingCenterOffsetX: 8, conceptRingCenterOffsetY: 5 })
    expect(auto.metrics.ring.initialCenter).toEqual({ x: 400, y: 300 })
    expect(moved.ringCenter.x).toBeCloseTo(auto.ringCenter.x + 8)
    expect(moved.ringCenter.y).toBeCloseTo(auto.ringCenter.y + 5)
    expect(moved.metrics.center).toEqual({ x: 400, y: 300 })
    expect(moved.metrics.stages!.overlapCleared.ringCenter).toEqual({ x: 400, y: 300 })
    expect(moved.metrics.stages!.ringSolved.ringCenter).toEqual(moved.ringCenter)
    expect(moved.metrics.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(25 - 1e-6)
    expect(moved.metrics.stages!.curveNarrowed.ringToLabelGapPx).toBe(moved.metrics.ringToLabelGap.finalPx)
    expect(moved.metrics.ring.minimumGapPx).toBe(25)
    const { box } = moved.callouts[0]!
    const distance = Math.hypot(
      Math.max(box.left - moved.ringCenter.x, moved.ringCenter.x - box.right, 0),
      Math.max(box.top - moved.ringCenter.y, moved.ringCenter.y - box.bottom, 0),
    )
    expect(moved.metrics.ringToLabelGap.finalPx).toBeCloseTo(distance - moved.ringRadius, 8)
    const anchor = moved.callouts[0]!.anchor
    expect(Math.hypot(anchor.x - moved.ringCenter.x, anchor.y - moved.ringCenter.y)).toBeCloseTo(moved.ringRadius + 3)
  })

  it('tries an axis-only shift at the centered radius when a larger ring loses on leader quality', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [161, 398, 654, 845, 941, 953].map(site),
      sequenceLength: 1000, topology: 'circular', mapSize: 560, mapWidth: 820, mapHeight: 560,
      center: 410, centerY: 280, radius: 560, outerFeatureOffset: 18,
      textHeight: 18, labelWidthForSite: () => 76, leaderMinInteriorDegrees: 105,
    })
    const { ring, curveTransform } = result.metrics
    expect(result.hasPlacementFailure).toBe(false)
    expect(ring.autoCenter.x).toBe(ring.initialCenter.x)
    expect(ring.autoCenter.y).toBeGreaterThan(ring.initialCenter.y + 2)
    expect(ring.autoRadius).toBeCloseTo(ring.centeredRadius, 8)
    expect(curveTransform.finalWidth).toBeLessThan(curveTransform.initialWidth)
  })

  it('keeps a wide polar cluster inside the viewport during packing and narrowing', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [1, 2, 3, 4].map(site), sequenceLength: 1000, topology: 'circular',
      mapSize: 700, mapWidth: 304, mapHeight: 700,
      center: 152, centerX: 152, centerY: 350, radius: 48,
      outerFeatureOffset: 18, textHeight: 14, labelPadding: 0,
      labelWidthForSite: (labelSite) => labelSite.start === 3 ? 145 : 64,
    })
    const { overlapCleared, ringSolved, curveNarrowed } = result.metrics.stages!
    expect(result.hasPlacementFailure).toBe(false)
    expect(curveNarrowed.axis).toBeLessThan(ringSolved.axis)
    for (const stage of [overlapCleared, curveNarrowed]) {
      expect(stage.callouts.every(({ box }) => box.left >= 1 && box.right <= 303)).toBe(true)
      expect(stage.callouts.every(({ box }, index) =>
        stage.callouts.slice(index + 1).every((other) => !boxesOverlap(box, other.box)),
      )).toBe(true)
    }
  })

  it('lets the ring extend past an empty arc during both the center shift and the squeeze', () => {
    const input = {
      sites: [210, 230, 250, 270, 290].map(site),
      sequenceLength: 1000, topology: 'circular' as const,
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX: 400, centerY: 300,
      radius: 300, outerFeatureOffset: 18,
    }
    const baseline = layoutCircularConceptCalloutsStrict(input)
    const shifted = layoutCircularConceptCalloutsStrict({ ...input, conceptRingCenterOffsetX: -48 })
    const { ringSolved, curveNarrowed } = shifted.metrics.stages!
    expect(shifted.ringRadius).toBeCloseTo(baseline.ringRadius, 5)
    expect(curveNarrowed.axis).toBeLessThan(ringSolved.axis)
    for (const stage of [ringSolved, curveNarrowed]) {
      expect(stage.placementFailure).toBe(false)
      expect(stage.ringCenter.x - stage.ringRadius).toBeLessThan(400 - stage.axis)
      expect(stage.ringToLabelGapPx).toBeGreaterThanOrEqual(13 - 1e-6)
    }

    const towardLabels = layoutCircularConceptCalloutsStrict({ ...input, conceptRingCenterOffsetX: 48 })
    expect(towardLabels.ringRadius).toBeLessThan(baseline.ringRadius)
    expect(towardLabels.hasPlacementFailure).toBe(false)

    const atEdge = layoutCircularConceptCalloutsStrict({ ...input, conceptRingCenterOffsetX: -150 })
    expect(atEdge.ringRadius).toBeLessThan(shifted.ringRadius)
    expect(atEdge.ringCenter.x - atEdge.ringRadius).toBeCloseTo(13)
    expect(atEdge.hasPlacementFailure).toBe(false)
  })

  it.each([[-40, 0], [40, 0], [0, -40], [0, 40]])('keeps the viewport gap with no labels and center offset (%i, %i)', (x, y) => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [], sequenceLength: 1000, topology: 'circular', mapSize: 600,
      center: 300, radius: 500, outerFeatureOffset: 18,
      conceptRingCenterOffsetX: x, conceptRingCenterOffsetY: y, conceptMinRingGapPx: 25,
    })
    expect(result.metrics.ring.initialRadius).toBe(275)
    expect(result.ringRadius).toBe(235)
    expect(result.hasPlacementFailure).toBe(false)
    expect(result.metrics.ringToLabelGap).toEqual({ initialPx: null, finalPx: null })
  })

  it('applies a ring-radius offset to geometry and honors the configured inside-bend floor', () => {
    const base = {
      sites: [site(250)], sequenceLength: 1000, topology: 'circular' as const,
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 300, outerFeatureOffset: 18,
    }
    const solved = layoutCircularConceptCalloutsStrict(base)
    const smaller = layoutCircularConceptCalloutsStrict({ ...base, conceptRingRadiusOffsetPx: -12 })
    expect(smaller.ringRadius).toBeCloseTo(solved.ringRadius - 12, 4)
    expect(smaller.callouts[0]!.anchor).not.toEqual(solved.callouts[0]!.anchor)
    expect(smaller.hasPlacementFailure).toBe(false)
    const settledAgain = layoutCircularConceptCalloutsStrict({
      ...base, radius: smaller.ringRadius, conceptRingRadiusCeiling: Math.hypot(base.mapWidth!, base.mapHeight!), conceptRingRadiusOffsetPx: -12,
    })
    expect(settledAgain.ringRadius).toBeCloseTo(smaller.ringRadius, 4)
    const permissive = layoutCircularConceptCalloutsStrict({ ...base, leaderMinInteriorDegrees: 60 })
    expect(permissive.callouts).toHaveLength(1)
    const crowded = { ...base, sites: [site(250), site(251)], radius: 280, labelForSite: () => 'a long overlapping enzyme label', labelWidthForSite: () => 180 }
    const permissiveBend = layoutCircularConceptCalloutsStrict({ ...crowded, leaderMinInteriorDegrees: 60 })
    const strictBend = layoutCircularConceptCalloutsStrict({ ...crowded, leaderMinInteriorDegrees: 120 })
    expect(strictBend.metrics.ring.centeredRadius).toBeLessThan(permissiveBend.metrics.ring.centeredRadius)
    expect(strictBend.metrics.stages!.ringSolved.callouts.every((callout) =>
      hasNonAcuteBend(callout.anchor, callout.elbow, callout.connectorEnd, 120),
    )).toBe(true)
  })

  it('reprojects from a shifted center and moves only labels in the new collision group', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250), site(261), site(627), site(768)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400, centerX: 400, centerY: 300,
      radius: 300, outerFeatureOffset: 18, textHeight: 18, labelWidthForSite: () => 45,
      conceptRingCenterOffsetX: 70, conceptRingCenterOffsetY: 9, conceptRingRadiusOffsetPx: -30,
    })
    const stage = result.metrics.stages!.ringSolved
    const labels = stage.callouts
    const turns = labels.map(({ anchor, elbow, connectorEnd }) => {
      const stubX = elbow.x - anchor.x, stubY = elbow.y - anchor.y
      const x = connectorEnd.x - elbow.x, y = connectorEnd.y - elbow.y
      return Math.atan2(Math.abs(stubX * y - stubY * x), stubX * x + stubY * y)
    })
    expect(stage.placementFailure).toBe(false)
    expect(labels.every((label, index) => labels.slice(index + 1).every((other) => !boxesOverlap(label.box, other.box)))).toBe(true)
    expect(Math.max(turns[0]!, turns[1]!)).toBeGreaterThan(0.005)
    expect(turns[2]).toBeCloseTo(0, 8)
    expect(turns[3]).toBeCloseTo(0, 8)
    expect(result.metrics.stages!.overlapCleared.ringCenter).toEqual({ x: 400, y: 300 })
  })

  it('slides a blocked radial label to retain the ring radius after a center shift', () => {
    const input = {
      sites: [site(200)], sequenceLength: 1000, topology: 'circular' as const,
      mapSize: 600, mapWidth: 600, mapHeight: 600, center: 300, centerX: 300, centerY: 300,
      radius: 300, outerFeatureOffset: 18, labelWidthForSite: () => 100, textHeight: 18,
    }
    const automatic = layoutCircularConceptCalloutsStrict(input)
    const shifted = layoutCircularConceptCalloutsStrict({ ...input, conceptRingCenterOffsetX: -2, conceptRingCenterOffsetY: -6 })
    const stage = shifted.metrics.stages!.ringSolved
    const { anchor, elbow, connectorEnd } = stage.callouts[0]!
    expect(stage.placementFailure).toBe(false)
    expect(stage.ringRadius).toBeCloseTo(automatic.ringRadius, 5)
    expect(stage.ringToLabelGapPx).toBeGreaterThanOrEqual(13)
    expect(hasNonAcuteBend(anchor, elbow, connectorEnd)).toBe(true)
    // A straight leader would end behind its elbow, which is outside the ellipse.
    expect(((elbow.x - 300) / stage.axis) ** 2 + ((elbow.y - 300) / (shifted.metrics.initialCurve.height / 2)) ** 2).toBeGreaterThan(1)
    expect(Math.abs((elbow.x - anchor.x) * (connectorEnd.y - elbow.y) -
      (elbow.y - anchor.y) * (connectorEnd.x - elbow.x))).toBeGreaterThan(1)

    const widerShift = layoutCircularConceptCalloutsStrict({ ...input, conceptRingCenterOffsetX: 60 })
    expect(widerShift.ringRadius).toBeLessThan(automatic.ringRadius)
    expect(widerShift.metrics.stages!.ringSolved.ringToLabelGapPx).toBeGreaterThanOrEqual(13 - 1e-6)
  })

  it('preserves a valid outgoing ray when squeezing an oblique label', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(375)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 250, outerFeatureOffset: 18,
      conceptRingRadiusOffsetPx: -30, leaderMinInteriorDegrees: 55,
    })
    expect(result.hasPlacementFailure).toBe(false)
    expect(result.metrics.curveTransform.horizontalScale).toBeLessThan(1)
    expect(result.metrics.ringToLabelGap.finalPx).toBeGreaterThanOrEqual(13 - 1e-6)
    expect(result.callouts.every((callout) => hasNonAcuteBend(callout.anchor, callout.elbow, callout.connectorEnd, 55))).toBe(true)
  })

  it('keeps the first stage radial and distinct from overlap-cleared packing', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250), site(251)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 280, outerFeatureOffset: 18,
      labelForSite: () => 'long enzyme label', labelWidthForSite: () => 130,
    })
    const radial = result.metrics.stages!.radialInitial.callouts
    const packed = result.metrics.stages!.overlapCleared.callouts
    expect(radial).toHaveLength(2)
    expect(result.metrics.overlapCountBeforePacking).toBeGreaterThan(0)
    expect(radial.some((callout, index) => Math.abs(callout.connectorEnd.y - packed[index]!.connectorEnd.y) > 0.01)).toBe(true)
    expect(result.metrics.stages!.radialInitial.violations).toContain('leader or label collision')
    expect(result.metrics.stages!.overlapCleared.violations).not.toContain('leader or label collision')
  })

  it('keeps cyclic order across the pole seam when heights overlap but boxes clear', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(988), site(12)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 100, outerFeatureOffset: 18,
      labelForSite: () => 'x', labelWidthForSite: () => 8, textHeight: 30,
    })
    const angularOrder = result.callouts.toSorted((a, b) => {
      const aa = (Math.atan2(a.connectorEnd.y - 300, a.connectorEnd.x - 400) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)
      const ba = (Math.atan2(b.connectorEnd.y - 300, b.connectorEnd.x - 400) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)
      return aa - ba
    })
    expect(result.hasPlacementFailure).toBe(false)
    expect(angularOrder.map((callout) => callout.site.start)).toEqual([12, 988])
    expect(Math.abs(result.callouts[0]!.connectorEnd.y - result.callouts[1]!.connectorEnd.y)).toBeLessThan(2)
  })

  it('keeps labels between fixed vertical poles and preserves input indexes', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(0), site(250), site(500), site(750)],
      sequenceLength: 1000,
      topology: 'circular',
      mapSize: 600,
      mapWidth: 800,
      mapHeight: 600,
      center: 400,
      centerX: 400,
      centerY: 300,
      radius: 300,
      outerFeatureOffset: 18,
    })

    expect(result.callouts).toHaveLength(4)
    expect(result.hasPlacementFailure).toBe(false)
    expect(result.callouts.map((callout) => callout.index).sort()).toEqual([0, 1, 2, 3])
    expect(result.callouts.every((callout) => callout.box.top >= 0 && callout.box.bottom <= 600)).toBe(true)
    expect(result.callouts.every((callout) => !boxIntersectsFeatureRing(callout.box, { x: 400, y: 300 }, result.ringRadius + 3))).toBe(true)
    expect(result.callouts.every((callout) => hasNonAcuteBend(callout.anchor, callout.elbow, callout.connectorEnd))).toBe(true)
    expect(result.ringRadius).toBeCloseTo(266.4, 3)
    expect(Math.max(...result.callouts.map((callout) => Math.abs(callout.connectorEnd.x - 400)))).toBeCloseTo(288, 3)
    expect(result.callouts.every((callout) => {
      const radial = { x: callout.elbow.x - callout.anchor.x, y: callout.elbow.y - callout.anchor.y }
      const leader = { x: callout.connectorEnd.x - callout.elbow.x, y: callout.connectorEnd.y - callout.elbow.y }
      return Math.abs(radial.x * leader.y - radial.y * leader.x) < 0.01
    })).toBe(true)
  })

  it('fans a colliding pair symmetrically around its radial start on the circle', () => {
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250), site(251)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600, center: 400,
      centerX: 400, centerY: 300, radius: 100, outerFeatureOffset: 18,
    })
    const deviations = result.callouts.map((callout) => {
      const actual = Math.atan2(callout.connectorEnd.y - 300, callout.connectorEnd.x - 400)
      return actual - circularMapAngle(callout.site.start, 1000, 'circular')
    })
    expect(result.hasPlacementFailure).toBe(false)
    expect(Math.abs(deviations[0]! + deviations[1]!)).toBeLessThan(0.01)
  })

  it('balances two unequal clusters independently during overlap clearing', () => {
    const sites = [245, 246, 247, 710, 711, 712, 713, 714, 715, 716, 717, 718].map(site)
    const result = layoutCircularConceptCalloutsStrict({
      sites, sequenceLength: 1000, topology: 'circular', mapSize: 600, mapWidth: 820, mapHeight: 600,
      center: 410, centerY: 300, radius: 180, outerFeatureOffset: 18,
      textHeight: 20, labelWidthForSite: () => 90,
    })
    const { metrics } = result
    const stage = metrics.stages!.overlapCleared
    const moves = stage.callouts.map(({ site, connectorEnd }) => {
      const delta = Math.atan2(connectorEnd.y - 300, connectorEnd.x - 410) - circularMapAngle(site.start, 1000, 'circular')
      return Math.atan2(Math.sin(delta), Math.cos(delta)) * 180 / Math.PI
    })
    expect(stage.placementFailure).toBe(false)
    expect(metrics.overlapCountBeforePacking).toBeGreaterThan(0)
    expect(metrics.overlapCountAfterPacking).toBe(0)
    for (const cluster of [moves.slice(0, 3), moves.slice(3)]) {
      expect(cluster[0]).toBeLessThan(-3)
      expect(cluster.at(-1)).toBeGreaterThan(3)
      expect(cluster.reduce((sum, move) => sum + Math.abs(move), 0) / cluster.length).toBeLessThan(10)
    }
  })

  it('balances a side fan past a neighboring radial label and retains it through the ring solve', () => {
    const sites = [222, ...Array.from({ length: 40 }, (_, index) => 230 + index)].map(site)
    const result = layoutCircularConceptCalloutsStrict({
      sites, sequenceLength: 1000, topology: 'circular', mapSize: 1572,
      mapWidth: 2040, mapHeight: 1572, center: 1020, centerY: 786,
      radius: 2500, rulerContactOffset: 1, outerFeatureOffset: 18,
      textHeight: 14, labelWidthForSite: () => 76,
    })
    const { radialInitial, overlapCleared } = result.metrics.stages!
    const [neighbor, ...cluster] = radialInitial.callouts
    expect(cluster.every(({ box }) => !boxesOverlap(neighbor!.box, box))).toBe(true)
    const moved = overlapCleared.callouts[0]!.connectorEnd
    expect(Math.atan2(moved.y - 786, moved.x - 1020) - circularMapAngle(222, 1000, 'circular')).toBeLessThan(-0.15)
    expect(result.metrics.overlapCountAfterPacking).toBe(0)
    expect(result.hasPlacementFailure).toBe(false)

    const turns = result.callouts.map(({ anchor, elbow, connectorEnd }) => {
      const radial = Math.atan2(elbow.y - anchor.y, elbow.x - anchor.x)
      const outgoing = Math.atan2(connectorEnd.y - elbow.y, connectorEnd.x - elbow.x)
      return Math.atan2(Math.sin(outgoing - radial), Math.cos(outgoing - radial)) * 180 / Math.PI
    })
    expect(Math.min(...turns)).toBeLessThan(-20)
    expect(Math.max(...turns)).toBeGreaterThan(20)
    expect(Math.max(...turns.map(Math.abs))).toBeLessThan(65)
  })

  it('discards an exhausted clockwise packing without moving the remaining labels', () => {
    const sites = Array.from({ length: 20 }, (_, index) => site(240 + index))
    const result = layoutCircularConceptCalloutsStrict({
      sites, sequenceLength: 1000, topology: 'circular', mapSize: 300, mapWidth: 550, mapHeight: 300,
      center: 275, centerY: 150, radius: 100, outerFeatureOffset: 18,
      textHeight: 28, labelWidthForSite: () => 90,
    })
    const { radialInitial, overlapCleared } = result.metrics.stages!
    expect(overlapCleared.violations).toContain('no valid label placement found during packing')
    expect(overlapCleared.callouts).toEqual(radialInitial.callouts)
    expect(result.metrics.overlapCountAfterPacking).toBe(result.metrics.overlapCountBeforePacking)
    expect(result.metrics.angularDisplacementDegrees.maximum).toBe(0)
  })

  it('packs a dense cluster as ordered rows on the same curve when angular packing runs out', () => {
    const sites = [152, 371, 566, 693, 845, 850, 863, 864, 869, 880, 891, 903, 908, 916].map(site)
    const result = layoutCircularConceptCalloutsStrict({
      sites, sequenceLength: 1000, topology: 'circular', mapSize: 460, mapWidth: 900, mapHeight: 460,
      center: 450, centerY: 230, radius: 460, outerFeatureOffset: 18,
      textHeight: 20, labelWidthForSite: () => 70,
    })
    expect(result.metrics.overlapCountBeforePacking).toBeGreaterThan(0)
    expect(result.metrics.overlapCountAfterPacking).toBe(0)
    expect(result.callouts).toHaveLength(sites.length)
    expect(result.hasPlacementFailure).toBe(false)
    const stage = result.metrics.stages!.overlapCleared
    const angles = stage.callouts.map(({ connectorEnd }) => {
      const x = connectorEnd.x - 450, y = connectorEnd.y - 230
      expect(Math.hypot(x, y)).toBeCloseTo(stage.axis, 8)
      return Math.atan2(y, x)
    })
    const turn = Math.PI * 2
    const winding = angles.reduce((sum, angle, index) =>
      sum + (angles[(index + 1) % angles.length]! - angle + turn) % turn, 0)
    expect(winding).toBeCloseTo(turn, 8)
  })

  it('lets a displaced pair leave a larger fan and straddle its own radial target', () => {
    const starts = [95, 105, ...Array.from({ length: 16 }, (_, index) => 190 + index), 306, 306, 450, 451, 490, 730, 780, 870]
    const result = layoutCircularConceptCalloutsStrict({
      sites: starts.map(site), sequenceLength: 1000, topology: 'circular', mapSize: 500,
      mapWidth: 900, mapHeight: 500, center: 450, centerY: 250, radius: Math.hypot(900, 500),
      conceptMinimumRingRadiusPx: 160, leaderMinInteriorDegrees: 90,
      textHeight: 14, labelWidthForSite: () => 75, outerFeatureOffset: 18,
    })
    const { ringSolved, curveNarrowed } = result.metrics.stages!
    const pair = curveNarrowed.callouts.filter(({ site }) => site.start === 306)
    const turns = pair.map(({ anchor, elbow, connectorEnd }) => {
      const ax = elbow.x - anchor.x, ay = elbow.y - anchor.y
      const bx = connectorEnd.x - elbow.x, by = connectorEnd.y - elbow.y
      return Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180 / Math.PI
    })
    expect(turns).toHaveLength(2)
    expect(turns[0]).toBeLessThan(0)
    expect(turns[1]).toBeGreaterThan(0)
    expect(Math.max(...turns.map(Math.abs))).toBeLessThan(8)
    expect(pair[1]!.box.top - pair[0]!.box.bottom).toBeGreaterThanOrEqual(2)
    expect(curveNarrowed.ringCenter).toEqual(ringSolved.ringCenter)
    expect(curveNarrowed.ringRadius).toBe(ringSolved.ringRadius)
    expect(curveNarrowed.violations).toEqual([])
  })

  it('lets the label beside a repaired pair use the newly open space', () => {
    const starts = [95, 105, ...Array.from({ length: 20 }, (_, index) => 190 + index * 4), 345, 370, 370, 450, 451, 490, 730, 780, 870]
    const result = layoutCircularConceptCalloutsStrict({
      sites: starts.map(site), sequenceLength: 1000, topology: 'circular', mapSize: 500,
      mapWidth: 900, mapHeight: 500, center: 450, centerY: 250, radius: Math.hypot(900, 500),
      conceptMinimumRingRadiusPx: 160, leaderMinInteriorDegrees: 90,
      textHeight: 14, labelWidthForSite: () => 75, outerFeatureOffset: 18,
    })
    const { anchor, elbow, connectorEnd } = result.callouts.find(({ site }) => site.start === 345)!
    const stubAngle = Math.atan2(elbow.y - anchor.y, elbow.x - anchor.x)
    const leaderAngle = Math.atan2(connectorEnd.y - elbow.y, connectorEnd.x - elbow.x)
    expect(leaderAngle).toBeCloseTo(stubAngle, 8)
    expect(result.metrics.stages!.curveNarrowed.violations).toEqual([])
  })

  it('uses the selected bend statistic to balance fans at a fixed ring and curve', () => {
    const input = {
      sites: [250, 256, 261, 266, 269, 270, 730, 742, 745, 748, 755, 770].map(site),
      sequenceLength: 1000, topology: 'circular' as const, mapSize: 540,
      mapWidth: 860, mapHeight: 540, center: 430, centerY: 270, radius: 540,
      outerFeatureOffset: 18, textHeight: 18, labelWidthForSite: () => 72,
    }
    const average = layoutCircularConceptCalloutsStrict({ ...input, conceptBendBalance: 'average' })
    const median = layoutCircularConceptCalloutsStrict({ ...input, conceptBendBalance: 'median' })
    const bendStats = (route: typeof average) => {
      const bends = route.callouts.map(({ anchor, elbow, connectorEnd }) => {
        const ax = elbow.x - anchor.x, ay = elbow.y - anchor.y
        const bx = connectorEnd.x - elbow.x, by = connectorEnd.y - elbow.y
        return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by))
      }).toSorted((a, b) => a - b)
      return {
        mean: bends.reduce((sum, bend) => sum + bend, 0) / bends.length,
        median: (bends[Math.floor((bends.length - 1) / 2)]! + bends[Math.floor(bends.length / 2)]!) / 2,
      }
    }
    expect(average.hasPlacementFailure).toBe(false)
    expect(median.hasPlacementFailure).toBe(false)
    expect(average.ringCenter).toEqual(median.ringCenter)
    expect(average.ringRadius).toBe(median.ringRadius)
    expect(average.metrics.curveTransform).toEqual(median.metrics.curveTransform)
    expect(bendStats(average).mean).toBeLessThan(bendStats(median).mean)
    expect(bendStats(median).median).toBeLessThan(bendStats(average).median)
  })

  it('tests the far polar shoulders at the fixed ring and keeps the better layout', () => {
    const input = {
      sites: [125, 375, 625, 875].map(site), sequenceLength: 1000, topology: 'circular' as const,
      mapSize: 600, mapWidth: 920, mapHeight: 600, center: 460, centerY: 300,
      radius: 200, outerFeatureOffset: 18, textHeight: 18, labelWidthForSite: () => 65,
      conceptRingCenterOffsetY: 25,
    }
    const baseline = layoutCircularConceptCalloutsStrict(input)
    const accepted = layoutCircularConceptCalloutsStrict({ ...input, conceptPolarShoulderInsetPercent: 8.5 })
    const rejected = layoutCircularConceptCalloutsStrict({ ...input, conceptPolarShoulderInsetPercent: 21.25 })
    expect(baseline.metrics.polarShoulderTrial).toBeUndefined()
    expect(accepted.metrics.polarShoulderTrial).toMatchObject({ status: 'accepted', lower: 0 })
    expect(accepted.metrics.polarShoulderTrial!.upper).toBeCloseTo(baseline.metrics.curveTransform.finalWidth * 0.085 / 2)
    expect(accepted.metrics.polarShoulderTrial!.meanLengthAfter)
      .toBeLessThan(accepted.metrics.polarShoulderTrial!.meanLengthBefore)
    expect(accepted.ringRadius).toBe(baseline.ringRadius)
    expect(accepted.ringCenter).toEqual(baseline.ringCenter)
    expect(accepted.metrics.poles).toEqual(baseline.metrics.poles)
    expect(accepted.metrics.curveTransform).toEqual(baseline.metrics.curveTransform)
    expect(accepted.hasPlacementFailure).toBe(false)
    expect(accepted.callouts[0]!.connectorEnd.x).toBeLessThan(baseline.callouts[0]!.connectorEnd.x)
    expect(accepted.callouts[1]!.connectorEnd.x).toBeCloseTo(baseline.callouts[1]!.connectorEnd.x, 8)
    expect(rejected.metrics.polarShoulderTrial?.status).toBe('no-improvement')
    expect(rejected.callouts).toEqual(baseline.callouts)

    const largerInput = { ...input, mapSize: 900, mapWidth: 1380, mapHeight: 900, center: 690, centerY: 450, radius: 300 }
    const largerBaseline = layoutCircularConceptCalloutsStrict(largerInput)
    const larger = layoutCircularConceptCalloutsStrict({ ...largerInput, conceptPolarShoulderInsetPercent: 8.5 })
    expect(larger.metrics.polarShoulderTrial!.upper).toBeCloseTo(largerBaseline.metrics.curveTransform.finalWidth * 0.085 / 2)
    expect(larger.metrics.polarShoulderTrial!.upper).toBeGreaterThan(accepted.metrics.polarShoulderTrial!.upper)
  })

  it.each([0, 500])('can pack across the pole at %i while keeping site order', (pole) => {
    const starts = Array.from({ length: 6 }, (_, index) => pole + index + 1)
    const result = layoutCircularConceptCalloutsStrict({
      sites: starts.map(site), sequenceLength: 1000, topology: 'circular', mapSize: 600,
      mapWidth: 820, mapHeight: 600, center: 410, centerY: 300, radius: 120,
      outerFeatureOffset: 18, textHeight: 20, labelWidthForSite: () => 70,
    })
    const { radialInitial, overlapCleared } = result.metrics.stages!
    expect(new Set(radialInitial.callouts.map(({ textAnchor }) => textAnchor)).size).toBe(1)
    expect(new Set(overlapCleared.callouts.map(({ textAnchor }) => textAnchor)).size).toBe(2)
    expect(overlapCleared.placementFailure).toBe(false)
    expect(result.hasPlacementFailure).toBe(false)

    const poleAngle = circularMapAngle(pole, 1000, 'circular')
    const aroundPole = overlapCleared.callouts.map(({ connectorEnd }) => {
      const delta = Math.atan2(connectorEnd.y - 300, connectorEnd.x - 410) - poleAngle
      return Math.atan2(Math.sin(delta), Math.cos(delta))
    })
    expect(aroundPole).toEqual(aroundPole.toSorted((a, b) => a - b))
  })

  it('shrinks the ring from packed attachments using original site directions', () => {
    const sites = Array.from({ length: 15 }, () => site(250))
    const result = layoutCircularConceptCalloutsStrict({
      sites, sequenceLength: 1000, topology: 'circular', mapSize: 600,
      mapWidth: 800, mapHeight: 600, center: 400, centerX: 400, centerY: 300,
      radius: 300, outerFeatureOffset: 18, labelForSite: () => 'same',
      labelWidthForSite: () => 30, textHeight: 20,
    })
    expect(result.ringRadius).toBeLessThan(264)
    expect(result.callouts.every((callout) => hasNonAcuteBend(callout.anchor, callout.elbow, callout.connectorEnd))).toBe(true)
  })

  it('keeps a dense same-side cluster on one fixed-pole curve and reports every label', () => {
    const sites = Array.from({ length: 18 }, (_, index) => site(220 + index * 3))
    const result = layoutCircularConceptCalloutsStrict({
      sites,
      sequenceLength: 1000,
      topology: 'circular',
      mapSize: 600,
      mapWidth: 800,
      mapHeight: 600,
      center: 400,
      centerX: 400,
      centerY: 300,
      radius: 120,
      outerFeatureOffset: 18,
    })

    expect(result.callouts).toHaveLength(sites.length)
    expect(result.ringRadius).toBe(120)
    expect(result.hasPlacementFailure).toBe(false)
    expect(result.callouts.every((callout, index) => result.callouts.slice(index + 1).every((other) => !boxesOverlap(callout.box, other.box)))).toBe(true)
    const halfHeight = 288
    const finalAxis = result.metrics.curveTransform.finalWidth / 2
    for (const { connectorEnd } of result.callouts) {
      expect(((connectorEnd.x - 400) / finalAxis) ** 2 + ((connectorEnd.y - 300) / halfHeight) ** 2).toBeCloseTo(1, 6)
    }
  })

  it('packs a lower-pole cluster without overlap or explicitly reports failure', () => {
    const sites = Array.from({ length: 20 }, (_, index) => site(455 + index * 2))
    const result = layoutCircularConceptCalloutsStrict({
      sites,
      sequenceLength: 1000,
      topology: 'circular',
      mapSize: 600,
      mapWidth: 600,
      mapHeight: 600,
      center: 300,
      centerX: 300,
      centerY: 300,
      radius: 100,
      outerFeatureOffset: 18,
    })
    const hasOverlaps = result.callouts.some((callout, index) =>
      result.callouts.slice(index + 1).some((other) => boxesOverlap(callout.box, other.box)),
    )

    expect(result.callouts).toHaveLength(sites.length)
    expect(hasOverlaps).toBe(false)
    expect(!hasOverlaps || result.hasPlacementFailure).toBe(true)
  })

  it('squeezes around a horizontal blocker without shrinking the ring', () => {
    const blocker: import('./mapLayout').EnzymeCallout = {
      site: site(900), index: 99, anchor: { x: 740, y: 300 }, elbow: { x: 740, y: 300 },
      connectorEnd: { x: 740, y: 300 }, x: 740, y: 300, label: 'blocker', textAnchor: 'start',
      box: { left: 740, right: 760, top: 294, bottom: 306 }, segments: [],
    }
    const result = layoutCircularConceptCalloutsStrict({
      sites: [site(250)], sequenceLength: 1000, topology: 'circular',
      mapSize: 600, mapWidth: 800, mapHeight: 600,
      center: 400, centerX: 400, centerY: 300, radius: 120,
      outerFeatureOffset: 18, initialPlaced: [blocker],
    })

    expect(result.hasPlacementFailure).toBe(false)
    expect(result.ringRadius).toBe(120)
    expect(result.callouts[0]?.connectorEnd.x).toBeLessThan(688)
    expect(Math.abs(result.callouts[0]!.connectorEnd.x - 400)).toBeLessThanOrEqual(288)
  })
})
