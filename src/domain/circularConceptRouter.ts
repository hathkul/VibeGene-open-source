import type { EnzymeCallout, EnzymeCalloutLayoutInput, EnzymeCalloutLayoutResult, Point } from './mapLayout'
import { boxIntersectsFeatureRing, clampCircularVerticalLabelGapPx, COLLISION_GAP, hasNonAcuteBend, polarPoint, segmentEntersFeatureRing } from './mapLayout'
import { BACKBONE_OUTSET, VIEW_PADDING, radialStub, labelEndpoint, labelBox, countOverlaps, centerOf, inputItems, packOnCurve, tryAxis, minimumGap, distanceToLabelBox, closestLabelDistance, viewportRadiusCap, ringCapAtAxis, optimizeRingCenter, radialItemsOnCurve, followsCyclicOrder, packForShiftedRadius, leaderLength, leaderLayoutScore, balanceFans } from './circularConceptPacking'
import type { ConceptLayoutInput, CurveHalfWidths, Item, PolarShoulders, PoleHeights } from './circularConceptTypes'

export const CONCEPT_MINIMUM_RING_RADIUS_PX = 160

export type CircularConceptRoutingSettings = {
  maxTurn: number
  ringOffset: number
  centerOffsetX: number
  centerOffsetY: number
  minGap: number
  polarShoulderInsetPercent: number
  bendBalance: 'average' | 'median'
}

export type CircularConceptLayoutMetrics = {
  layoutDimensions: { width: number; height: number }
  center: Point
  poles: { top: number; bottom: number }
  poleStretchPx?: PoleHeights
  bendTargetRelaxed?: boolean
  referenceRadiusLocked?: boolean
  initialCurve: { width: number; height: number; radius: number }
  ringToLabelGap: { initialPx: number | null; finalPx: number | null }
  overlapCountBeforePacking: number
  overlapCountAfterPacking: number
  angularDisplacementDegrees: { median: number; maximum: number }
  ring: { initialRadius: number; finalRadius: number; shrink: number; centerDisplacement: number; initialCenter: Point; autoCenter: Point; finalCenter: Point; centeredRadius: number; autoRadius: number; minimumGapPx: number }
  curveTransform: { initialWidth: number; finalWidth: number; height: number; horizontalScale: number; halfWidths?: CurveHalfWidths }
  polarShoulderTrial?: PolarShoulders & {
    status: 'accepted' | 'invalid' | 'no-improvement'
    meanLengthBefore: number
    meanLengthAfter?: number
    violations?: string[]
  }
  timingsMs: { setup: number; packing: number; ringCalculation: number; validation: number; squeeze: number; total: number }
  radiusSolve?: {
    initialRadius: number
    finalRadius: number
    shrink: number
    routerInvocations: number
    routerCallsDurationMs: number
    solveDurationMs: number
  }
  execution?: {
    durationMs: number
    scope: 'radius solve + final layout construction'
    radiusSolveCacheHit: boolean
    radiusSolveReused: boolean
    finalLayoutCacheHit: boolean
  }
  centerOptimization: 'optimized'
  /** Actual layouts evaluated at each conceptual step, for diagnostic display. */
  stages?: {
    radialInitial: CircularConceptStageSnapshot
    overlapCleared: CircularConceptStageSnapshot
    ringSolved: CircularConceptStageSnapshot
    curveNarrowed: CircularConceptStageSnapshot
  }
  selectedStage?: 'radialInitial' | 'overlapCleared' | 'ringSolved' | 'curveNarrowed'
}

const poleFor = (y: number): keyof PoleHeights => y < 0 ? 'upper' : 'lower'
const poleHeight = (heights: PoleHeights, y: number) => heights[poleFor(y)]
const curveY = (center: Point, heights: PoleHeights, angle: number) => {
  const sine = Math.sin(angle)
  return center.y + sine * poleHeight(heights, sine)
}
const curveSine = (center: Point, heights: PoleHeights, y: number) =>
  Math.max(-1, Math.min(1, (y - center.y) / poleHeight(heights, y - center.y)))

export type CircularConceptStageSnapshot = {
  axis: number
  halfWidths?: CurveHalfWidths
  ringRadius: number
  ringCenter: Point
  ringToLabelGapPx: number | null
  callouts: EnzymeCallout[]
  placementFailure: boolean
  violations: string[]
}

export type CircularConceptLayoutResult = EnzymeCalloutLayoutResult & { ringRadius: number; ringCenter: Point; metrics: CircularConceptLayoutMetrics }

export function prepareConceptGapPreview(stage: CircularConceptStageSnapshot, dimensions: { width: number; height: number }, maxTurn: number, currentGap: number, minimumRadius = 0, maximumRadius = Infinity) {
  if (stage.placementFailure || stage.ringRadius <= 0) return null
  const { ringCenter: { x, y }, ringRadius, ringToLabelGapPx } = stage
  const edgeDistance = Math.min(x, dimensions.width - x, y, dimensions.height - y)
  const labelDistance = ringToLabelGapPx === null ? Infinity : ringRadius + ringToLabelGapPx
  const turn = maxTurn * Math.PI / 180
  const bendFactor = Math.cos(turn) / Math.max(1e-9, Math.sin(turn))
  const leaders = stage.callouts.map((callout) => {
    const dx = callout.elbow.x - callout.anchor.x
    const dy = callout.elbow.y - callout.anchor.y
    const length = Math.hypot(dx, dy)
    return { callout, ux: dx / length, uy: dy / length }
  })
  let bendRadius = Infinity
  for (const { callout: { elbow, connectorEnd }, ux, uy } of leaders) {
    const dx = connectorEnd.x - elbow.x, dy = connectorEnd.y - elbow.y
    bendRadius = Math.min(bendRadius, ringRadius + dx * ux + dy * uy - bendFactor * Math.abs(dy * ux - dx * uy))
  }
  const cap = (gap: number) => Math.min(bendRadius, labelDistance - gap, edgeDistance - Math.max(gap, BACKBONE_OUTSET))
  // Keep any intentional radius slack, such as a negative dashboard offset.
  const slack = Math.max(0, cap(currentGap) - ringRadius)
  return (gap: number): CircularConceptStageSnapshot => {
    const radius = Math.max(minimumRadius, Math.min(maximumRadius, cap(gap) - slack))
    const delta = radius - ringRadius
    const callouts = leaders.map(({ callout, ux, uy }): EnzymeCallout => {
      const anchor = { x: callout.anchor.x + ux * delta, y: callout.anchor.y + uy * delta }
      const elbow = { x: callout.elbow.x + ux * delta, y: callout.elbow.y + uy * delta }
      return { ...callout, anchor, elbow, segments: [[anchor, elbow], [elbow, callout.connectorEnd]] }
    })
    return { ...stage, ringRadius: radius, callouts, ringToLabelGapPx: Number.isFinite(labelDistance) ? labelDistance - radius : null }
  }
}

export function summarizeCircularConceptRadiusSolve(input: {
  initialRadius: number
  finalRadius: number
  routerInvocations: number
  routerCallsDurationMs: number
  solveDurationMs: number
}) {
  return {
    ...input,
    shrink: input.initialRadius - input.finalRadius,
  }
}

const CONCEPT_FLOOR_REPAIR_SCALES = [1, 2, 3, 4] as const

function prepareConceptPacking(original: EnzymeCalloutLayoutInput, floor: number) {
  const width = original.mapWidth ?? original.mapSize
  const height = original.mapHeight ?? original.mapSize
  const oldCenter = centerOf(original)
  const items = inputItems(original, oldCenter, 0)
  const poleInset = Math.max(12, ...items.map((item) => item.height))
  const contact = original.rulerContactOffset ?? 3
  const minAxis = floor + Math.max(minimumGap(original), contact + radialStub()) + 1
  const wide = Math.max(width, Math.ceil(2 * (minAxis + VIEW_PADDING + Math.max(0, ...items.map((item) => item.width)))))
  const labelGap = clampCircularVerticalLabelGapPx(original.circularVerticalLabelGapPx)
  const targetInterior = original.leaderMinInteriorDegrees ?? 90
  let packingMs = 0
  const bounds = (attemptWidth: number, growth: PoleHeights, growEquator: boolean, relaxBend: boolean) => {
    const attemptHeight = height + growth.upper + growth.lower
    const dx = (attemptWidth - width) / 2, dy = growth.upper
    const center = { x: oldCenter.x + dx, y: oldCenter.y + dy }
    const input: ConceptLayoutInput = dx || attemptHeight !== height || relaxBend ? {
      ...original, overflowLabelGap: labelGap,
      mapWidth: attemptWidth, mapHeight: attemptHeight, centerX: center.x, centerY: center.y,
      leaderMinInteriorDegrees: relaxBend ? 0 : targetInterior,
      initialPlaced: original.initialPlaced?.map((callout) => {
        const translate = ({ x, y }: Point) => ({ x: x + dx, y: y + dy })
        const { left, right, top, bottom } = callout.box
        return { ...callout, x: callout.x + dx, y: callout.y + dy,
          anchor: translate(callout.anchor), elbow: translate(callout.elbow), connectorEnd: translate(callout.connectorEnd),
          box: { left: left + dx, right: right + dx, top: top + dy, bottom: bottom + dy },
          segments: callout.segments.map(([from, to]): [Point, Point] => [translate(from), translate(to)]) }
      }),
    } : original
    const leftRoom = center.x - VIEW_PADDING, rightRoom = attemptWidth - center.x - VIEW_PADDING
    const vertical = Math.min(oldCenter.y, height - oldCenter.y) - poleInset
    let horizontal = Math.min(leftRoom, rightRoom)
    for (const item of items) {
      const projection = Math.abs(Math.cos(item.angle))
      const room = (item.side === 'left' ? leftRoom : rightRoom) - item.width
      if (projection > 1e-9 && room >= 0) horizontal = Math.min(horizontal, room / projection)
    }
    const nominalAxis = Math.max(1, Math.min(horizontal, vertical))
    const verticalRoom = { upper: center.y - poleInset, lower: attemptHeight - center.y - poleInset }
    const overflow = attemptHeight > height
    const axis = overflow ? Math.max(1, Math.min(horizontal, growEquator
      ? Math.min(verticalRoom.upper, verticalRoom.lower) : Math.max(nominalAxis, minAxis))) : nominalAxis
    const poleHeights = {
      upper: growth.upper ? Math.max(1, verticalRoom.upper) : nominalAxis,
      lower: growth.lower ? Math.max(1, verticalRoom.lower) : nominalAxis,
    }
    return { input, center, axis, poleHeights, nominalAxis, attemptHeight }
  }
  const attempt = (attemptWidth: number, growth: PoleHeights, tryShift: boolean, growEquator = false, relaxBend = false) => {
    const { input, center, axis, poleHeights, nominalAxis, attemptHeight } = bounds(attemptWidth, growth, growEquator, relaxBend)
    const nominal = items.map((item) => {
      const y = curveY(center, poleHeights, item.angle)
      return { ...item, idealY: y, y }
    })
    const radial = axis === poleHeights.upper && axis === poleHeights.lower
      ? nominal : radialItemsOnCurve(nominal, center, poleHeights, axis, center) ?? nominal
    const top = Math.max(0, center.y - poleHeights.upper), bottom = Math.min(attemptHeight, center.y + poleHeights.lower)
    const started = performance.now()
    const pack = (bendAllowed?: (item: Item) => boolean) => packOnCurve(radial, top, bottom,
      center, poleHeights, axis, attemptWidth, attemptHeight, 'middleOut', bendAllowed, undefined, input.overflowLabelGap)
    let ringCenter = center
    let packing: ReturnType<typeof packOnCurve>
    let fits = true
    let blockedIndex: number | undefined
    let bendTargetRelaxed = false
    if (floor <= 0) {
      packing = pack()
    } else {
      const protectedRadius = floor + contact + (input.overflowLabelGap === undefined ? 0 : COLLISION_GAP)
      const gap = floor + minimumGap(input)
      const anchors = radial.map(({ site }) => ({
        anchor: polarPoint(site.start, input.sequenceLength, center.x, center.y, floor, contact, input.topology),
        elbow: polarPoint(site.start, input.sequenceLength, center.x, center.y, floor, contact + radialStub(), input.topology),
      }))
      packing = pack((item) => {
        const { anchor, elbow } = anchors[item.index]!
        const endpoint = labelEndpoint(item, center, axis)
        const box = labelBox(item, endpoint)
        return distanceToLabelBox(center, box) >= gap - 1e-6 &&
          !boxIntersectsFeatureRing(box, center, protectedRadius) &&
          hasNonAcuteBend(anchor, elbow, endpoint, input.leaderMinInteriorDegrees ?? 90) &&
          !segmentEntersFeatureRing([elbow, endpoint], center, protectedRadius)
      })
      const validated = packing.failed ? null : tryAxis(input, center, axis, floor, packing)
      fits = validated !== null && !validated.failed
      blockedIndex = packing.blockedIndex ?? validated?.blockedIndex
      let accepted = fits ? validated : null
      if (!fits && (attemptHeight > height || relaxBend)) {
        const reversed = packForShiftedRadius(input, radial, center, poleHeights, axis, center, floor, attemptHeight, -1)
        const trial = reversed && tryAxis(input, center, axis, floor, reversed)
        if (reversed && trial && !trial.failed) {
          packing = reversed
          accepted = trial
          fits = true
        }
      }
      if (!fits && tryShift) {
        const unconstrained = packing.failed ? pack() : packing
        const shifted = optimizeRingCenter(input, unconstrained.items, center, Math.max(poleHeights.upper, poleHeights.lower), axis)
        if (viewportRadiusCap(input, shifted) >= floor && Math.hypot(shifted.x - center.x, shifted.y - center.y) > 0.5) {
          const targets = radialItemsOnCurve(radial, center, poleHeights, axis, shifted)
          const shiftedPacking = targets && packForShiftedRadius(input, targets, center, poleHeights, axis, shifted, floor, attemptHeight, 1)
          const trial = shiftedPacking && tryAxis(input, center, axis, floor, shiftedPacking, shifted)
          if (shiftedPacking && trial && !trial.failed) {
            packing = shiftedPacking
            ringCenter = shifted
            accepted = trial
            fits = true
          }
        }
      }
      bendTargetRelaxed = relaxBend && Boolean(accepted?.callouts.some(({ anchor, elbow, connectorEnd }) =>
        !hasNonAcuteBend(anchor, elbow, connectorEnd, targetInterior)))
    }
    packingMs += performance.now() - started
    const blockedItem = blockedIndex === undefined ? undefined : items[blockedIndex]
    const blockedPole = blockedItem ? poleFor(Math.sin(blockedItem.siteAngle)) : undefined
    const poleStretchPx = { upper: poleHeights.upper - nominalAxis, lower: poleHeights.lower - nominalAxis }
    return {
      input: relaxBend && !bendTargetRelaxed ? { ...input, leaderMinInteriorDegrees: targetInterior } : input,
      center, axis, poleHeights, radial, packing, ringCenter, fits, packingMs, blockedPole, poleStretchPx, bendTargetRelaxed,
    }
  }

  const noGrowth = { upper: 0, lower: 0 }
  const initial = attempt(width, noGrowth, true)
  if (initial.fits) return initial
  // Check room at the ring floor before making the canvas taller. Bend quality
  // still ranks placements, but a missed target alone does not trigger scroll.
  const softViewport = attempt(width, noGrowth, false, false, true)
  if (softViewport.fits) return softViewport
  const quadrantFootprints = {
    upper: { left: 0, right: 0 },
    lower: { left: 0, right: 0 },
  }
  for (const item of items) {
    quadrantFootprints[poleFor(Math.sin(item.siteAngle))][item.side] += item.height + labelGap
  }
  const heightForRing = minAxis + poleInset
  const requiredGrowth = {
    upper: Math.max(0, Math.ceil(heightForRing - oldCenter.y)),
    lower: Math.max(0, Math.ceil(heightForRing - (height - oldCenter.y))),
  }
  const widthCanHoldRing = Math.min(oldCenter.x, width - oldCenter.x) >= floor + Math.max(minimumGap(original), BACKBONE_OUTSET)
  const widths = width >= wide ? [width] : widthCanHoldRing ? [width, wide] : [wide]
  let diagnostic = initial
  for (const attemptWidth of widths) {
    const { nominalAxis } = bounds(attemptWidth, noGrowth, false, false)
    const stepFor = (pole: keyof PoleHeights) => {
      const { left, right } = quadrantFootprints[pole]
      const rows = Math.max(left, right)
      // Side quadrants can share rows. Their busiest footprint sets the
      // estimate. A fraction of that footprint allows for crowding within a quadrant.
      return Math.ceil(Math.max(poleInset * 2, rows - nominalAxis, rows / 3))
    }
    const preferred = softViewport.blockedPole ?? initial.blockedPole ?? (stepFor('upper') >= stepFor('lower') ? 'upper' : 'lower')
    const opposite = preferred === 'upper' ? 'lower' : 'upper'
    const candidates = CONCEPT_FLOOR_REPAIR_SCALES.flatMap((scale) => {
      const growthFor = (pole: keyof PoleHeights) => Math.max(requiredGrowth[pole], stepFor(pole) * scale)
      return [
        { growth: { ...requiredGrowth, [preferred]: growthFor(preferred) }, widenEquator: false },
        { growth: { ...requiredGrowth, [opposite]: growthFor(opposite) }, widenEquator: false },
        { growth: { upper: growthFor('upper'), lower: growthFor('lower') }, widenEquator: true },
      ]
    }).sort((a, b) => a.growth.upper + a.growth.lower - b.growth.upper - b.growth.lower)
    const tried = new Map<string, ReturnType<typeof attempt>>()
    const evaluate = ({ growth, widenEquator }: (typeof candidates)[number]) => {
      const key = `${growth.upper}:${growth.lower}:${widenEquator}`
      const cached = tried.get(key)
      if (cached) return cached
      const result = attempt(attemptWidth, growth, tried.size === 0, widenEquator, true)
      tried.set(key, result)
      return result
    }
    const required = requiredGrowth.upper + requiredGrowth.lower
    const extra = (growth: PoleHeights) => growth.upper + growth.lower - required
    const split = (total: number, upperFraction: number) => {
      const upper = Math.round(total * upperFraction)
      return {
        growth: { upper: requiredGrowth.upper + upper, lower: requiredGrowth.lower + total - upper },
        widenEquator: upper > 0 && upper < total,
      }
    }
    for (const candidate of candidates) {
      const result = evaluate(candidate)
      if (result.fits) {
        let winner = result
        let high = extra(candidate.growth)
        if (high === 0) return { ...winner, packingMs }
        let fraction = (candidate.growth.upper - requiredGrowth.upper) / high
        const refine = (steps: number) => {
          let low = 0
          for (let step = 0; step < steps && high - low > poleInset; step += 1) {
            const total = Math.floor((low + high) / 2)
            const trial = evaluate(split(total, fraction))
            if (trial.fits) {
              winner = trial
              high = total
            } else low = total
          }
        }
        refine(3)
        // A different division of the same room can help both crowded fans.
        // Try it at a shorter height, so no extra empty canvas can win.
        const upperRows = Math.max(quadrantFootprints.upper.left, quadrantFootprints.upper.right)
        const lowerRows = Math.max(quadrantFootprints.lower.left, quadrantFootprints.lower.right)
        const byDemand = upperRows / Math.max(1, upperRows + lowerRows)
        for (const alternative of new Set([1 - fraction, byDemand])) {
          if (Math.abs(alternative - fraction) < 0.05 || high <= poleInset) continue
          const total = high - Math.ceil(poleInset / 2)
          const trial = evaluate(split(total, alternative))
          if (trial.fits) {
            winner = trial
            high = total
            fraction = alternative
            refine(4)
          }
        }
        return { ...winner, packingMs }
      }
      if (viewportRadiusCap(diagnostic.input, diagnostic.ringCenter) < floor &&
          viewportRadiusCap(result.input, result.ringCenter) >= floor) diagnostic = result
    }
  }
  return { ...diagnostic, packingMs }
}

/**
 * Fixed-pole concept route: pack labels angularly on the starting circle while
 * preserving cyclic order, derive the ring from those attachments, then squeeze
 * the fixed-pole curve while repacking labels in cyclic order.
 */
export function layoutCircularConceptCalloutsStrict(original: EnzymeCalloutLayoutInput): CircularConceptLayoutResult {
  const totalStarted = performance.now()
  const floor = original.conceptMinimumRingRadiusPx ?? 0
  const { input, center, axis: startAxis, poleHeights, poleStretchPx, radial: items, packing: packedItems, ringCenter: referenceCenter, fits, packingMs, bendTargetRelaxed } =
    prepareConceptPacking(original, floor)
  const width = input.mapWidth ?? input.mapSize
  const height = input.mapHeight ?? input.mapSize
  const overflow = width > (original.mapWidth ?? original.mapSize) || height > (original.mapHeight ?? original.mapSize)
  const keepReferenceRadius = floor > 0 && (overflow || bendTargetRelaxed || !fits)
  const topPole = center.y - poleHeights.upper, bottomPole = center.y + poleHeights.lower
  const halfHeight = (poleHeights.upper + poleHeights.lower) / 2
  const overlapCountBeforePacking = countOverlaps(items, center, startAxis)
  const setupMs = performance.now() - totalStarted - packingMs
  const overlapCountAfterPacking = countOverlaps(packedItems.items, center, startAxis)
  const angularDisplacements = packedItems.items.map((item, index) => {
    const delta = item.angle - items[index]!.angle
    return Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) * 180 / Math.PI
  }).toSorted((a, b) => a - b)
  const median = angularDisplacements.length
    ? angularDisplacements.length % 2
      ? angularDisplacements[Math.floor(angularDisplacements.length / 2)]!
      : (angularDisplacements[angularDisplacements.length / 2 - 1]! + angularDisplacements[angularDisplacements.length / 2]!) / 2
    : 0
  const ringCalculationStarted = performance.now()
  const centeredCap = keepReferenceRadius ? floor : Math.max(floor, ringCapAtAxis(input, packedItems.items, center, startAxis, center))
  const radialBoxes = items.map((item) => ({ box: labelBox(item, labelEndpoint(item, center, startAxis)) }))
  const initialRingRadius = keepReferenceRadius ? floor : Math.max(floor, Math.min(input.conceptRingRadiusCeiling ?? input.radius,
    viewportRadiusCap(input, center), closestLabelDistance(input, center, radialBoxes) - minimumGap(input)))
  const scoreAtCenter = (trial: ReturnType<typeof tryAxis>) =>
    leaderLayoutScore(trial.callouts, Math.min(width, height), halfHeight - centeredCap)
  const evaluateCenter = (ringCenter: Point, packing: { items: Item[]; failed: boolean }, fixedRadius?: number) => {
    const radius = fixedRadius ?? (keepReferenceRadius ? floor : Math.max(floor, ringCapAtAxis(input, packing.items, center, startAxis, ringCenter)))
    const layout = tryAxis(input, center, startAxis, radius, packing, ringCenter)
    return { ringCenter, packing, radius, layout, score: scoreAtCenter(layout) }
  }
  const improves = (candidate: ReturnType<typeof evaluateCenter>, best: ReturnType<typeof evaluateCenter>) =>
    !candidate.layout.failed && (best.layout.failed || candidate.score < best.score - 1e-8 ||
      (Math.abs(candidate.score - best.score) <= 1e-8 && candidate.radius > best.radius + 1e-6))

  const evaluateReprojectedCenter = (ringCenter: Point, balance = true, fixedRadius?: number) => {
    const projected = radialItemsOnCurve(items, center, poleHeights, startAxis, ringCenter)
    if (!projected) return evaluateCenter(ringCenter, packedItems, fixedRadius)
    const packing = packOnCurve(projected, topPole, bottomPole, center,
      poleHeights, startAxis, width, height, balance ? 'localMiddleOut' : 'local', undefined, undefined, input.overflowLabelGap)
    const balanced = evaluateCenter(ringCenter, packing, fixedRadius)
    if (!packing.baseline) return balanced
    const local = evaluateCenter(ringCenter, packing.baseline, fixedRadius)
    return improves(balanced, local) ? balanced : local
  }

  const centeredPacked = evaluateCenter(referenceCenter, packedItems)
  const centeredRadial = evaluateReprojectedCenter(center, false)
  const centered = improves(centeredRadial, centeredPacked) ? centeredRadial : centeredPacked
  let best = centered
  const centerInput = bendTargetRelaxed ? { ...input, leaderMinInteriorDegrees: original.leaderMinInteriorDegrees } : input
  const proposedCenter = optimizeRingCenter(centerInput, centered.packing.items, center, halfHeight, startAxis)
  if (Math.hypot(proposedCenter.x - center.x, proposedCenter.y - center.y) > 0.002) {
    const trial = evaluateReprojectedCenter(proposedCenter)
    if (improves(trial, best)) best = trial
    // Recalculate once: projecting and repacking can change the bindings of
    // the radius cap. The full label packing is never inside the center search.
    const revised = optimizeRingCenter(centerInput, trial.packing.items, center, halfHeight, startAxis)
    if (Math.hypot(revised.x - proposedCenter.x, revised.y - proposedCenter.y) > 0.002 &&
        Math.hypot(revised.x - center.x, revised.y - center.y) > 0.002) {
      const correction = evaluateReprojectedCenter(revised)
      if (improves(correction, best)) best = correction
    }
    if (best === centered && !centered.layout.failed) {
      // The radius search can combine a helpful shift with a competing one.
      // Compare just the dominant component at the already feasible radius.
      const axisCenter = Math.abs(proposedCenter.x - center.x) > Math.abs(proposedCenter.y - center.y)
        ? { x: proposedCenter.x, y: center.y }
        : { x: center.x, y: proposedCenter.y }
      if (centered.radius <= viewportRadiusCap(input, axisCenter) + 1e-6) {
        const axisTrial = evaluateReprojectedCenter(axisCenter, true, centered.radius)
        if (improves(axisTrial, best)) best = axisTrial
      }
    }
  }
  const autoCenter = best.ringCenter
  const centeredRadius = centered.radius
  const autoRadius = best.radius
  const offsetX = input.conceptRingCenterOffsetX ?? 0
  const offsetY = input.conceptRingCenterOffsetY ?? 0
  const edgeInset = floor + Math.max(minimumGap(input), BACKBONE_OUTSET)
  let ringCenter = floor > 0 && (offsetX || offsetY) ? {
    x: Math.max(edgeInset, Math.min(width - edgeInset, autoCenter.x + offsetX)),
    y: Math.max(edgeInset, Math.min(height - edgeInset, autoCenter.y + offsetY)),
  } : { x: autoCenter.x + offsetX, y: autoCenter.y + offsetY }
  const requestedRadius = keepReferenceRadius ? floor : Math.max(floor, autoRadius + (input.conceptRingRadiusOffsetPx ?? 0))
  let ringPacking = best.packing
  let ringRadius = Math.max(floor, Math.min(requestedRadius, viewportRadiusCap(input, ringCenter)))
  let ringSolved = best.layout
  if (offsetX || offsetY) {
    const radial = radialItemsOnCurve(items, center, poleHeights, startAxis, ringCenter)
    const shifted = evaluateReprojectedCenter(ringCenter)
    const upper = ringRadius
    ringRadius = Math.min(upper, shifted.radius)
    ringPacking = shifted.packing
    ringSolved = ringRadius === shifted.radius ? shifted.layout :
      tryAxis(input, center, startAxis, ringRadius, ringPacking, ringCenter)
    const tryShiftedRadius = (radius: number) => {
      for (const direction of [1, -1] as const) {
        const packing = packForShiftedRadius(input, radial ?? shifted.packing.items, center, poleHeights, startAxis, ringCenter, radius, height, direction)
        if (!packing) continue
        const trial = tryAxis(input, center, startAxis, radius, packing, ringCenter)
        if (trial.failed) continue
        ringPacking = packing
        ringRadius = radius
        ringSolved = trial
        return true
      }
      return false
    }
    // Try the requested radius (capped by the viewport) before settling for the
    // radius the radial labels allow. Refine only the gap between those two.
    if (upper > 0 && (upper > ringRadius + 1e-6 || ringSolved.failed) && !tryShiftedRadius(upper)) {
      let high = upper
      for (let i = 0; i < 5 && high - ringRadius > 0.25; i += 1) {
        const radius = (ringRadius + high) / 2
        if (!tryShiftedRadius(radius)) high = radius
      }
    }
  } else if (ringRadius !== best.radius) {
    ringSolved = tryAxis(input, center, startAxis, ringRadius, ringPacking, ringCenter)
  }
  if (floor > 0 && (offsetX || offsetY) && ringSolved.failed && !best.layout.failed) {
    ringCenter = autoCenter
    ringRadius = Math.min(best.radius, requestedRadius)
    ringPacking = best.packing
    ringSolved = ringRadius === best.radius ? best.layout : tryAxis(input, center, startAxis, ringRadius, ringPacking, ringCenter)
  }
  const ringCalculationMs = performance.now() - ringCalculationStarted
  const ringStarted = performance.now()
  const radialInitial = tryAxis(input, center, startAxis, initialRingRadius, { items, failed: false })
  const overlapCleared = tryAxis(input, center, startAxis, floor || initialRingRadius, packedItems, referenceCenter)
  const starting = ringSolved

  const squeezeStarted = performance.now()
  // Hold that ring fixed while narrowing the curve. Do not accept a zero-radius
  // degeneration as a feasible layout; the start candidate remains the explicit
  // failed result when no squeezed candidate passes.
  // Only occupied parts of the curve constrain the ring. Sample positive widths
  // and let the candidate label boxes and leaders determine feasibility.
  const lowerBound = Math.min(startAxis, 1)
  const baselineOrder = starting.callouts.toSorted((a, b) =>
    Math.atan2(a.connectorEnd.y - center.y, a.connectorEnd.x - center.x) -
    Math.atan2(b.connectorEnd.y - center.y, b.connectorEnd.x - center.x)).map((callout) => callout.index)
  const isValidCandidate = (trial: typeof starting) => {
    if (baselineOrder.length > 2) {
      const byIndex = new Map(trial.callouts.map((callout) => [callout.index, callout]))
      const angles = baselineOrder.map((index) => {
        const point = byIndex.get(index)!.connectorEnd
        return Math.atan2(point.y - center.y, point.x - center.x)
      })
      let winding = 0
      for (let i = 0; i < angles.length; i += 1) {
        winding += (angles[(i + 1) % angles.length]! - angles[i]! + Math.PI * 2) % (Math.PI * 2)
      }
      if (winding > Math.PI * 2 + 1e-6) return false
    }
    if (trial.failed) return false
    return true
  }
  // Search a bounded set of smooth profiles from the target gap outwards.
  // Repack on each profile so colliding fans can move together in angular order.
  // The old ring-solved candidate is retained whenever no valid trial improves it.
  const score = (trial: typeof starting) => leaderLayoutScore(trial.callouts, Math.min(width, height), halfHeight - ringRadius)
  let result = starting
  let bestScore = isValidCandidate(starting) ? score(starting) : Infinity
  // Each candidate is a full ellipse with the same vertical poles. Use a
  // radial seed and the preceding stage's packed positions as starting points.
  const tryWidth = (axis: number) => {
    const radialSeed = radialItemsOnCurve(items, center, poleHeights, axis, ringCenter)
    let valid = false
    for (const seed of (radialSeed ? [radialSeed, ringPacking.items] : [ringPacking.items])) {
      const repacked = packOnCurve(seed, topPole, bottomPole,
        center, poleHeights, axis, width, height, 'local', undefined, undefined, input.overflowLabelGap)
      if (repacked.failed) continue
      const trial = tryAxis(input, center, axis, ringRadius, repacked, ringCenter)
      if (!isValidCandidate(trial)) continue
      valid = true
      const candidateScore = score(trial)
      if (candidateScore < bestScore) {
        result = trial
        bestScore = candidateScore
      }
    }
    return valid
  }
  if (ringRadius > 0 && items.length && fits) {
    const samples = 8
    let lastFailed = lowerBound
    let firstValid: number | undefined
    for (let step = 0; step <= samples; step += 1) {
      const axis = lowerBound + (startAxis - lowerBound) * step / samples
      const valid = tryWidth(axis)
      if (firstValid === undefined) {
        if (valid) firstValid = axis
        else lastFailed = axis
      }
      if (startAxis === lowerBound) break
    }
    // Recover intermediate widths at the clearance boundary. The coarse
    // samples alone can leave a sizeable jump between adjacent offsets.
    if (firstValid !== undefined) {
      let high = firstValid
      let low = lastFailed
      for (let i = 0; i < 5 && high - low > 0.5; i += 1) {
        const axis = (high + low) / 2
        if (tryWidth(axis)) high = axis
        else low = axis
      }
    }
  }
  result = balanceFans(input, items, center, poleHeights, ringCenter, result)
  let appliedShoulders: PolarShoulders | undefined
  let polarShoulderTrial: CircularConceptLayoutMetrics['polarShoulderTrial']
  const inset = result.axis * Math.min(input.conceptPolarShoulderInsetPercent ?? 0, 25) / 100
  if (inset > 0 && items.length && fits && isValidCandidate(result)) {
    const displacement = ringCenter.y - center.y
    // On a centered ring both ends are equally far away. Otherwise, test the
    // shoulders at the pole the ring moved away from.
    const shoulders = { upper: displacement >= -0.5 ? inset : 0, lower: displacement <= 0.5 ? inset : 0 }
    const { axis } = result
    const retained = result.callouts.map(({ index, connectorEnd, textAnchor }) => ({
      ...items[index]!,
      angle: Math.atan2(curveSine(center, poleHeights, connectorEnd.y), (connectorEnd.x - center.x) / axis),
      y: connectorEnd.y,
      side: textAnchor === 'start' ? 'right' as const : 'left' as const,
    }))
    const retainedOrder = retained.toSorted((a, b) => a.angle - b.angle).map(({ index }) => index)
    const projected = radialItemsOnCurve(items, center, poleHeights, axis, ringCenter, shoulders)
    const affected = retained.map((item) =>
      (item.y < center.y ? shoulders.upper : shoulders.lower) > 0 ? projected?.[item.index] ?? item : item)
    const seed = followsCyclicOrder(retainedOrder, affected) ? affected : retained
    const evaluateShoulders = (seed: Item[]) => {
      const repacked = packOnCurve(seed, topPole, bottomPole, center,
        poleHeights, axis, width, height, 'local', undefined, shoulders, input.overflowLabelGap)
      return tryAxis(input, center, axis, ringRadius, repacked, ringCenter, shoulders)
    }
    let trial = evaluateShoulders(seed)
    // Radial reprojection can reopen a dense fan. Try retaining the packed
    // angular positions before ruling out this same curve.
    if (seed !== retained && !isValidCandidate(trial)) trial = evaluateShoulders(retained)
    const meanLength = (layout: typeof result) =>
      layout.callouts.reduce((sum, callout) => sum + leaderLength(callout), 0) / layout.callouts.length
    const before = meanLength(result)
    polarShoulderTrial = { ...shoulders, status: 'invalid', meanLengthBefore: before,
      violations: trial.violations.length ? trial.violations : ['cyclic label order changed'] }
    if (isValidCandidate(trial)) {
      const balanced = balanceFans(input, items, center, poleHeights, ringCenter, trial, shoulders)
      const after = meanLength(balanced)
      const improves = after < before - 1e-6 && score(balanced) < score(result) - 1e-8
      polarShoulderTrial = { ...shoulders, status: improves ? 'accepted' : 'no-improvement', meanLengthBefore: before, meanLengthAfter: after }
      if (improves) {
        result = balanced
        appliedShoulders = shoulders
      }
    }
  }
  // Estimate independent limits using the existing angular slots. Only the
  // combined curve needs a packing pass and full collision validation.
  if (items.length && fits && isValidCandidate(result)) {
    const contact = input.rulerContactOffset ?? 3
    const protectedRadius = ringRadius + contact
    const requiredDistance = ringRadius + minimumGap(input)
    const minInterior = input.leaderMinInteriorDegrees ?? 90
    const byIndex = new Map(result.callouts.map((callout) => [callout.index, callout]))
    const retained = result.callouts.map(({ index, connectorEnd, textAnchor }) => {
      const side = textAnchor === 'start' ? 'right' : 'left'
      const angle = Math.asin(curveSine(center, poleHeights, connectorEnd.y))
      return { ...items[index]!, side, y: connectorEnd.y, angle: side === 'left' ? Math.PI - angle : angle } satisfies Item
    })
    const fits = (item: Item, axis: number | CurveHalfWidths) => {
      const endpoint = labelEndpoint(item, center, axis, appliedShoulders)
      const box = labelBox(item, endpoint)
      const { anchor, elbow } = byIndex.get(item.index)!
      return distanceToLabelBox(ringCenter, box) >= requiredDistance - 1e-6 &&
        !boxIntersectsFeatureRing(box, ringCenter, protectedRadius) &&
        hasNonAcuteBend(anchor, elbow, endpoint, minInterior) &&
        !segmentEntersFeatureRing([elbow, endpoint], ringCenter, protectedRadius)
    }
    const halfWidth = (side: Item['side']) => {
      const labels = retained.filter((item) => item.side === side)
      if (!labels.length || !labels.every((item) => fits(item, result.axis))) return result.axis
      let low = lowerBound
      let high = result.axis
      for (let step = 0; step < 10 && high - low > 0.25; step += 1) {
        const candidate = (low + high) / 2
        if (labels.every((item) => fits(item, candidate))) high = candidate
        else low = candidate
      }
      const sideScore = (axis: number) => leaderLayoutScore(labels.map((item) => ({
        ...byIndex.get(item.index)!, connectorEnd: labelEndpoint(item, center, axis, appliedShoulders),
      })), Math.min(width, height), halfHeight - ringRadius)
      let best = result.axis
      let bestSideScore = sideScore(best)
      for (const fraction of [0.25, 0.5, 0.75, 1]) {
        const candidate = result.axis + (high - result.axis) * fraction
        if (!labels.every((item) => fits(item, candidate))) continue
        const quality = sideScore(candidate)
        if (quality < bestSideScore) {
          best = candidate
          bestSideScore = quality
        }
      }
      return best
    }
    const halfWidths = { left: halfWidth('left'), right: halfWidth('right') }
    if (Math.abs(halfWidths.left - halfWidths.right) >= 0.5) {
      const repacked = packOnCurve(retained, topPole, bottomPole, center,
        poleHeights, halfWidths, width, height, 'local', (item) => fits(item, halfWidths), appliedShoulders, input.overflowLabelGap)
      const trial = tryAxis(input, center, halfWidths, ringRadius, repacked, ringCenter, appliedShoulders)
      if (isValidCandidate(trial) && score(trial) < score(result) - 1e-8) result = trial
    }
  }
  const total = performance.now() - totalStarted
  const squeezeMs = performance.now() - squeezeStarted
  const ringAndValidationMs = squeezeStarted - ringStarted
  const finalWidth = result.axis * 2
  return { callouts: result.callouts, ...(overflow ? { overflowMode: true } : {}), ringRadius: result.ringRadius, ringCenter, hasPlacementFailure: result.failed, metrics: {
    layoutDimensions: { width, height }, center, poles: { top: topPole, bottom: bottomPole },
    ...(overflow ? { poleStretchPx } : {}),
    ...(bendTargetRelaxed ? { bendTargetRelaxed } : {}),
    ...(keepReferenceRadius ? { referenceRadiusLocked: true } : {}),
    initialCurve: { width: startAxis * 2, height: halfHeight * 2, radius: halfHeight },
    overlapCountBeforePacking, overlapCountAfterPacking,
    angularDisplacementDegrees: { median, maximum: angularDisplacements.at(-1) ?? 0 },
    ring: { initialRadius: initialRingRadius, finalRadius: result.ringRadius, shrink: initialRingRadius - result.ringRadius, centerDisplacement: Math.hypot(ringCenter.x - center.x, ringCenter.y - center.y), initialCenter: center, autoCenter, finalCenter: ringCenter, centeredRadius, autoRadius, minimumGapPx: minimumGap(input) },
    ringToLabelGap: {
      initialPx: radialInitial.ringToLabelGapPx,
      finalPx: result.ringToLabelGapPx,
    },
    curveTransform: { initialWidth: startAxis * 2, finalWidth, height: halfHeight * 2, horizontalScale: startAxis > 0 ? result.axis / startAxis : 1, halfWidths: result.halfWidths },
    polarShoulderTrial,
    timingsMs: { setup: setupMs, packing: packingMs, ringCalculation: ringCalculationMs, validation: ringAndValidationMs, squeeze: squeezeMs, total },
    centerOptimization: 'optimized', selectedStage: 'curveNarrowed',
    stages: {
      radialInitial: { axis: startAxis, ringRadius: initialRingRadius, ringCenter: center, ringToLabelGapPx: radialInitial.ringToLabelGapPx, callouts: radialInitial.callouts, placementFailure: radialInitial.failed, violations: radialInitial.violations },
      overlapCleared: { axis: startAxis, ringRadius: floor || initialRingRadius, ringCenter: referenceCenter, ringToLabelGapPx: overlapCleared.ringToLabelGapPx, callouts: overlapCleared.callouts, placementFailure: overlapCleared.failed, violations: overlapCleared.violations },
      ringSolved: { axis: startAxis, ringRadius, ringCenter, ringToLabelGapPx: ringSolved.ringToLabelGapPx, callouts: ringSolved.callouts, placementFailure: ringSolved.failed, violations: ringSolved.violations },
      curveNarrowed: { axis: result.axis, halfWidths: result.halfWidths, ringRadius: result.ringRadius, ringCenter, ringToLabelGapPx: result.ringToLabelGapPx, callouts: result.callouts, placementFailure: result.failed, violations: result.violations },
    },
  } }
}
