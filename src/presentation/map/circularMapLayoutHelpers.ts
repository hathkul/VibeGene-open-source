import { isOrfFeature } from '../../domain/orfPrediction'
import {
  collectLayoutViolations,
  validateCircularLayoutGeometry,
  type EnzymeCallout,
  type EnzymeCalloutLayoutInput,
} from '../../domain/mapLayout'
import { enforceAllOrNoneEnzymeCallouts, expectedEnzymeSiteCounts } from '../../domain/enzymeLabelBudget'
import { CIRCULAR_LEADER_INK_CLEARANCE_PX } from './conceptLeaderAttachment'
import {
  CIRCULAR_FEATURE_HALF_WIDTH_PX,
  circularFeatureLevelLimit,
} from '../../domain/circularMapResponsive'
import { CONCEPT_MINIMUM_RING_RADIUS_PX, layoutCircularConceptCalloutsStrict } from '../../domain/circularConceptRouter'
import { circularMapPolarPoint, circularMapSweepRadians } from '../../domain/circularMapGeometry'
import { preferredFeatureLabelSegmentIds } from '../../domain/featureLabelPlacement'
import type { RestrictionSite, SequenceRecord } from '../../domain/types'
import {
  constrainCircularFeatureLevels,
  featureGapConnectors,
  featureLevelBand,
  featurePriority,
  type FeatureRenderInfo,
} from './featureRendering'
import { calloutLabelForSite, featureDisplayName } from './mapPrimitives'
import { elapsedMs, type RouterClock, type RouterProfileEntry } from './circularMapDiagnostics'

export type MapLayoutMode = 'standard' | 'arcOverflow'

/** Router results can omit enzyme callouts, so array positions are not input indices. */
export function splitCircularFeatureCallouts<T>(
  callouts: EnzymeCallout[],
  baseSiteCount: number,
  candidates: Array<{ info: T }>,
) {
  const baseCallouts: EnzymeCallout[] = []
  const featureCallouts: Array<{ info: T; callout: EnzymeCallout }> = []
  for (const callout of callouts) {
    if (callout.index < baseSiteCount) {
      baseCallouts.push(callout)
      continue
    }
    const candidate = candidates[callout.index - baseSiteCount]
    if (candidate) featureCallouts.push({ info: candidate.info, callout })
  }
  return { baseCallouts, featureCallouts }
}

const MAX_INNER_FEATURE_LABELS = 60
export type CircularMapLayoutHelperScope = {
  record: SequenceRecord
  centerX: number
  centerY: number
  responsiveMapPolicy: ReturnType<typeof import('../../domain/circularMapResponsive').circularMapFeaturePolicy>
  featureTrackStart: number
  nominalFeatureTrackGap: number
  renderedFeatures: FeatureRenderInfo[]
  featureInlineFontSizePx: number
  displaySettings: { features: { labelsVisible: boolean } }
  allowOuterFeatureLabels: boolean
  conceptMinInteriorDegrees?: number
  conceptRingRadiusOffsetPx?: number
  conceptRingCenterOffsetX?: number
  conceptRingCenterOffsetY?: number
  conceptMinRingGapPx?: number
  conceptPolarShoulderInsetPercent?: number
  conceptBendBalance?: EnzymeCalloutLayoutInput['conceptBendBalance']
  routerProfileEnabled: boolean
  layoutMapSize: number
  layoutMapWidth: number
  layoutMapHeight: number
  enzymeOuterOffset: number
  showEnzymePositions: boolean
  outsideLabelFontSizePx: number
  enzymeCalloutSites: RestrictionSite[]
  primerCalloutSites: RestrictionSite[]
  prioritizedOuterFeatureBudget: number
  circularCalloutPadding: (site: RestrictionSite) => number
  circularVerticalLabelGapPx?: number
  circularCalloutTextWidth: (site: RestrictionSite, label: string) => number
  circularCalloutTextHeight?: (site: RestrictionSite, label: string) => number
  /** Compute expensive violation details only when diagnostics are enabled. */
  includeViolationDetails?: boolean
  /** Rebuild the rendered ring anchor used for final geometry validation. */
  renderedCalloutAnchor?: (
    callout: EnzymeCallout,
    returnedCenter: { x: number; y: number },
    radius: number,
  ) => { x: number; y: number }
}

export function createCircularMapLayoutHelpers(scope: CircularMapLayoutHelperScope) {
  const {
    record,
    centerX,
    centerY,
    responsiveMapPolicy,
    featureTrackStart,
    nominalFeatureTrackGap,
    renderedFeatures,
    featureInlineFontSizePx,
    displaySettings,
    allowOuterFeatureLabels,
    conceptMinInteriorDegrees = 90,
    conceptRingRadiusOffsetPx = 0,
    conceptRingCenterOffsetX,
    conceptRingCenterOffsetY,
    conceptMinRingGapPx,
    conceptBendBalance,
    conceptPolarShoulderInsetPercent,
    routerProfileEnabled,
    layoutMapSize,
    layoutMapWidth,
    layoutMapHeight,
    enzymeOuterOffset,
    showEnzymePositions,
    outsideLabelFontSizePx,
    enzymeCalloutSites,
    primerCalloutSites,
    prioritizedOuterFeatureBudget,
    circularCalloutPadding,
    circularVerticalLabelGapPx = 2,
    circularCalloutTextWidth,
    circularCalloutTextHeight,
    renderedCalloutAnchor,
    includeViolationDetails = false,
  } = scope

  function polarPoint(position: number, offset: number, baseRadius: number, center = { x: centerX, y: centerY }) {
    return circularMapPolarPoint(position, record.sequence.length, center.x, center.y, baseRadius, offset, record.topology)
  }

  function layoutArcDirected(
    startPosition: number,
    endPosition: number,
    offset: number,
    baseRadius: number,
    sweepFlag: 0 | 1 = 1,
    explicitSpan?: number,
    center?: { x: number; y: number },
  ) {
    const start = polarPoint(startPosition, offset, baseRadius, center)
    const end = polarPoint(endPosition, offset, baseRadius, center)
    const length = Math.max(1, record.sequence.length)
    const rawSpan =
      explicitSpan ??
      (endPosition >= startPosition
        ? endPosition - startPosition
        : record.topology === 'linear'
          ? Math.abs(endPosition - startPosition)
          : length - startPosition + endPosition)
    const span = Math.max(1, rawSpan)
    const angularSpan = (span / length) * circularMapSweepRadians(record.topology)
    const largeArc = angularSpan > Math.PI ? 1 : 0
    return `M ${start.x} ${start.y} A ${baseRadius + offset} ${baseRadius + offset} 0 ${largeArc} ${sweepFlag} ${end.x} ${end.y}`
  }

  function featureTrackGapFor(_mapRadius: number) {
    void _mapRadius
    // Keep a readable ring spacing; drop deeper rows instead of compressing gaps.
    return nominalFeatureTrackGap
  }

  function featureLevelLimitAt(mapRadius: number) {
    const policyLimit = Math.min(
      circularFeatureLevelLimit(responsiveMapPolicy.shortSide, mapRadius),
      responsiveMapPolicy.featureLevelLimit,
    )
    const usableDepth = Math.max(0, mapRadius - 52 - featureTrackStart)
    const fitByGap = Math.max(0, Math.floor(usableDepth / nominalFeatureTrackGap))
    return Math.min(policyLimit, fitByGap)
  }

  function featureRadiusAt(level: number, mapRadius: number) {
    return mapRadius - (featureTrackStart + level * featureTrackGapFor(mapRadius))
  }

  function featureSpan(info: FeatureRenderInfo) {
    return info.end >= info.start ? info.end - info.start : record.sequence.length - info.start + info.end
  }

  function featureLabelFitsAtRadius(info: FeatureRenderInfo, mapRadius: number) {
    const length = record.sequence.length
    if (length <= 0) return false
    const charWidth = featureInlineFontSizePx * 0.56
    const labelWidth = featureDisplayName(info.feature).length * charWidth + 12
    const arcLength = (featureSpan(info) / length) * circularMapSweepRadians(record.topology) * featureRadiusAt(info.level, mapRadius)
    return arcLength >= labelWidth && featureSpan(info) > length * 0.035
  }

  function featureLabelArcAtRadius(info: FeatureRenderInfo, labelRadius: number, center?: { x: number; y: number }) {
    const mid = (info.start + info.end) / 2
    const shouldReverseText = mid > record.sequence.length * 0.25 && mid < record.sequence.length * 0.75
    const span = featureSpan(info)
    return shouldReverseText ? layoutArcDirected(info.end, info.start, 0, labelRadius, 0, span, center) : layoutArcDirected(info.start, info.end, 0, labelRadius, 1, span, center)
  }

  /** Short mid-feature arc for a noColor label backdrop (path stroke, not glyph stroke). */
  function featureNoColorLabelBackdropArc(info: FeatureRenderInfo, labelRadius: number, labelWidthPx: number, center?: { x: number; y: number }) {
    const length = Math.max(1, record.sequence.length)
    const mid = ((info.start + info.end) / 2 + length) % length
    const sweep = circularMapSweepRadians(record.topology) * labelRadius
    // The caller supplies text width plus the compact visual padding. Keep
    // layout-fit reserves out of the visible knockout.
    const pad = 0
    const spanBp = Math.min(
      featureSpan(info),
      Math.max(12, Math.ceil(((labelWidthPx + pad) / Math.max(1, sweep)) * length)),
    )
    const half = spanBp / 2
    let start = mid - half
    let end = mid + half
    if (record.topology === 'circular') {
      start = ((start % length) + length) % length
      end = ((end % length) + length) % length
    } else {
      start = Math.max(0, start)
      end = Math.min(length, end)
    }
    const shouldReverseText = mid > length * 0.25 && mid < length * 0.75
    const span = end >= start ? end - start : length - start + end
    return shouldReverseText
      ? layoutArcDirected(end, start, 0, labelRadius, 0, span, center)
      : layoutArcDirected(start, end, 0, labelRadius, 1, span, center)
  }

  function featureInnerLabelAtRadius(info: FeatureRenderInfo, radialUnits: number, withLine: boolean, mapRadius: number) {
    const midpoint = (info.start + info.end) / 2
    const trackRadius = featureRadiusAt(info.level, mapRadius)
    const labelRadius = Math.max(34, trackRadius - radialUnits * featureTrackGapFor(mapRadius))
    // The leader used to leave the middle of the band, so it crossed the fill.
    // The band outline is 1.2px, centered on the rim, and the leader stroke is
    // 1px. Starting one outline-width inside the fill keeps both strokes in the lumen.
    const anchorRadius = withLine
      ? trackRadius - CIRCULAR_FEATURE_HALF_WIDTH_PX - 1.2
      : trackRadius
    const anchor = polarPoint(midpoint, 0, anchorRadius)
    const labelWidth = featureDisplayName(info.feature).length * featureInlineFontSizePx * 0.56 + 14
    const labelSpan = Math.min(record.sequence.length * 0.24, Math.max(record.sequence.length * 0.025, (labelWidth / (circularMapSweepRadians(record.topology) * labelRadius)) * record.sequence.length))
    const labelStart = midpoint - labelSpan / 2
    const labelEnd = midpoint + labelSpan / 2
    const labelPath = featureLabelArcAtRadius({ ...info, start: labelStart, end: labelEnd }, labelRadius)
    const labelPoint = polarPoint(midpoint, 0, labelRadius)
    // The label path runs through the glyph center. The painted glyph box sits
    // about a pixel outside the em, so stop an extra pixel short of half the
    // font plus the outside-leader ink clearance.
    const leaderEndRadius = Math.min(
      anchorRadius - 1,
      labelRadius + featureInlineFontSizePx / 2 + 1 + CIRCULAR_LEADER_INK_CLEARANCE_PX,
    )
    const leaderEnd = polarPoint(midpoint, 0, withLine ? leaderEndRadius : labelRadius)
    return { kind: 'inner' as const, anchor, labelPoint, leaderEnd, labelPath, labelStart, labelEnd, withLine }
  }

  function circularRanges(start: number, end: number) {
    const length = record.sequence.length
    const normalizedStart = ((start % length) + length) % length
    const normalizedEnd = ((end % length) + length) % length
    const span = end >= start ? end - start : length - start + end
    if (span >= length) return [{ start: 0, end: length }]
    return normalizedEnd >= normalizedStart
      ? [{ start: normalizedStart, end: normalizedEnd }]
      : [
          { start: normalizedStart, end: length },
          { start: 0, end: normalizedEnd },
        ]
  }

  function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
    return circularRanges(aStart, aEnd).some((a) => circularRanges(bStart, bEnd).some((b) => a.start < b.end && b.start < a.end))
  }

  function featureSitesForOuterFeatures(outerFeatureInfos: FeatureRenderInfo[]) {
    return outerFeatureInfos.map((info) => {
      const midpoint = Math.round((info.start + info.end) / 2) % record.sequence.length
      return {
        enzyme: {
          name: featureDisplayName(info.feature),
          notation: '',
          recognition: '',
          cutTop: 0,
          cutBottom: 0,
          type: 'II' as const,
          overhang: { type: 'blunt' as const, sequence: null, length: 0 },
          manufacturers: [],
          notes: [],
        },
        start: midpoint,
        end: midpoint,
        match: '__feature_callout__',
        cutTop: midpoint,
        cutBottom: midpoint,
      }
    })
  }

  function externalFeatureCandidates(outerFeatureInfos: FeatureRenderInfo[]) {
    return outerFeatureInfos
      .map((info) => ({
        info,
        site: featureSitesForOuterFeatures([info])[0],
      }))
      .toSorted(
        (a, b) =>
          Number(Boolean(b.info.feature.prioritizeDisplay)) -
            Number(Boolean(a.info.feature.prioritizeDisplay)) ||
          featurePriority(a.info.feature.type) - featurePriority(b.info.feature.type) ||
          featureSpan(b.info) - featureSpan(a.info) ||
          featureDisplayName(a.info.feature).localeCompare(featureDisplayName(b.info.feature)),
      )
  }

  function routableCombinedCallouts(
    outerFeatureInfos: FeatureRenderInfo[],
    mapRadius: number,
    profileEntries?: RouterProfileEntry[],
    profileClock: RouterClock | null = null,
  ) {
    const started = profileEntries && profileClock ? profileClock.now() : 0
    const candidates = externalFeatureCandidates(outerFeatureInfos).slice(0, prioritizedOuterFeatureBudget)
    const baseSites = [...enzymeCalloutSites, ...primerCalloutSites]
    const sites = [...baseSites, ...candidates.map((candidate) => candidate.site)]
    const input: EnzymeCalloutLayoutInput = {
      sites,
      sequenceLength: record.sequence.length,
      topology: record.topology,
      mapSize: layoutMapSize,
      mapWidth: layoutMapWidth,
      mapHeight: layoutMapHeight,
      center: centerX,
      centerX,
      centerY,
      radius: mapRadius,
      outerFeatureOffset: enzymeOuterOffset,
      rulerContactOffset: 1,
      leaderMinInteriorDegrees: conceptMinInteriorDegrees,
      conceptRingRadiusOffsetPx,
      conceptRingCenterOffsetX,
      conceptRingCenterOffsetY,
      conceptMinRingGapPx,
      conceptBendBalance,
      conceptPolarShoulderInsetPercent,
      conceptRingRadiusCeiling: Math.hypot(layoutMapWidth, layoutMapHeight),
      conceptMinimumRingRadiusPx: CONCEPT_MINIMUM_RING_RADIUS_PX,
      labelForSite: (site) => calloutLabelForSite(site, showEnzymePositions),
      textHeightForSite: (site) =>
        circularCalloutTextHeight?.(site, calloutLabelForSite(site, showEnzymePositions)) ??
        (site.match === '__feature_callout__'
          ? outsideLabelFontSizePx + 14
          : site.match.startsWith('__primer_callout__')
            ? outsideLabelFontSizePx + 4
            : outsideLabelFontSizePx + 2),
      labelPaddingForSite: circularCalloutPadding,
      circularVerticalLabelGapPx,
      labelWidthForSite: circularCalloutTextWidth,
    }
    const raw = layoutCircularConceptCalloutsStrict(input)
    const expected = expectedEnzymeSiteCounts(sites)
    const { callouts, droppedEnzymes } = enforceAllOrNoneEnzymeCallouts(raw.callouts, expected)
    const placementFailure = raw.hasPlacementFailure || droppedEnzymes.length > 0
    if (droppedEnzymes.length && routerProfileEnabled) {
      console.info('[circularRouter][allOrNone]', {
        droppedEnzymes,
        before: raw.callouts.length,
        after: callouts.length,
        expectedFromInput: [...expected.entries()],
      })
    }

    const returnedCenter = raw.ringCenter ?? { x: centerX, y: centerY }
    const bounds = raw.metrics?.layoutDimensions
    const validationInput = {
      ...input,
      ...(bounds ? { mapWidth: bounds.width, mapHeight: bounds.height } : {}),
      ...(raw.metrics?.bendTargetRelaxed ? { leaderMinInteriorDegrees: 0 } : {}),
      centerX: returnedCenter.x,
      centerY: returnedCenter.y,
      radius: raw.ringRadius ?? mapRadius,
    }
    const validationCallouts = renderedCalloutAnchor
      ? callouts.map((callout) => {
          const anchor = renderedCalloutAnchor(callout, returnedCenter, validationInput.radius)
          return {
            ...callout,
            anchor,
            segments: [[anchor, callout.elbow], [callout.elbow, callout.connectorEnd]] as EnzymeCallout['segments'],
          }
        })
      : callouts
    const validation = validateCircularLayoutGeometry(
      { ...raw, callouts, hasPlacementFailure: placementFailure },
      validationInput,
      validationCallouts,
    )
    const strictInvalid = validation.nonBoundsViolations
    let violations = includeViolationDetails || !validation.hasViolations
      ? collectLayoutViolations(validationCallouts, validationInput)
      : ['placement failure or layout violation detected']
    if (!violations.length && placementFailure) violations = ['router reported placement failure']
    profileEntries?.push({
      step: 'routableCombinedCallouts',
      ms: elapsedMs(profileClock, started),
      details: `r=${mapRadius} candidatesIn=${outerFeatureInfos.length} kept=${candidates.length} violations=${violations.length} strictInvalid=${strictInvalid ? 1 : 0}`,
    })
    return {
      callouts,
      candidates,
      violations,
      baseSiteCount: baseSites.length,
      strictInvalid,
      placementFailure,
      nonBoundsGeometryViolation: validation.nonBoundsGeometryViolation,
      mode: (raw.overflowMode ? 'arcOverflow' : 'standard') as MapLayoutMode,
      ringCenterX: raw.ringCenter?.x,
      ringCenterY: raw.ringCenter?.y,
      ringRadius: raw.ringRadius,
      conceptMetrics: raw.metrics,
    }
  }

  function renderedFeaturesAtRadius(mapRadius: number) {
    return constrainCircularFeatureLevels(
      renderedFeatures,
      featureLevelLimitAt(mapRadius),
      true,
    )
  }

  function featureCalloutPlanAtRadius(mapRadius: number) {
    if (!displaySettings.features.labelsVisible) {
      return {
        layouts: new Map<
          string,
          ReturnType<typeof featureInnerLabelAtRadius> | {
            kind: 'outer'
            callout: EnzymeCallout
            renderLevel: number
          }
        >(),
        outerFeatureInfos: [] as FeatureRenderInfo[],
        preferredLabelSegmentIds: new Set<string>(),
        gapLabelConnectors: new Map<string, ReturnType<typeof featureGapConnectors>[number]>(),
      }
    }

    const radiusFeatures = renderedFeaturesAtRadius(mapRadius)
    const labelableFeatures = radiusFeatures.filter((info) => !isOrfFeature(info.feature))
    const arcFittingSegmentIds = new Set(
      labelableFeatures.filter((info) => featureLabelFitsAtRadius(info, mapRadius)).map((info) => info.segmentId),
    )
    const preferredLabelSegmentIds = preferredFeatureLabelSegmentIds(
      labelableFeatures.map((info) => ({
        feature: info.feature,
        segmentId: info.segmentId,
        start: info.start,
        end: info.end,
        span: featureSpan(info),
      })),
      (candidate) => arcFittingSegmentIds.has(candidate.segmentId),
    )
    const arcFittingFeatureIds = new Set(
      labelableFeatures.filter((info) => arcFittingSegmentIds.has(info.segmentId)).map((info) => info.feature.id),
    )
    const gapLabelConnectors = new Map<string, ReturnType<typeof featureGapConnectors>[number]>()
    const labelWidthForFeature = (featureId: string) => {
      const feature = labelableFeatures.find((info) => info.feature.id === featureId)?.feature
      return feature ? featureDisplayName(feature).length * featureInlineFontSizePx * 0.56 + 12 : Infinity
    }
    featureGapConnectors(radiusFeatures, record.sequence.length).forEach((gap) => {
      if (arcFittingFeatureIds.has(gap.featureId) || gapLabelConnectors.has(gap.featureId)) return
      const radius = featureRadiusAt(gap.level, mapRadius)
      const gapArcLength = ((gap.end - gap.start) / Math.max(1, record.sequence.length)) * circularMapSweepRadians(record.topology) * radius
      if (gapArcLength < labelWidthForFeature(gap.featureId)) return
      const overlapsOtherBody = radiusFeatures.some(
        (other) =>
          other.feature.id !== gap.featureId &&
          featureLevelBand(other.level) === featureLevelBand(gap.level) &&
          rangesOverlap(gap.start, gap.end, other.start, other.end),
      )
      if (!overlapsOtherBody) gapLabelConnectors.set(gap.featureId, gap)
    })
    const labelSegments = labelableFeatures.filter(
      (info) => preferredLabelSegmentIds.has(info.segmentId) && !gapLabelConnectors.has(info.feature.id),
    )

    const occupancy = new Map<number, Array<{ start: number; end: number }>>()
    const layouts = new Map<string, ReturnType<typeof featureInnerLabelAtRadius> | { kind: 'outer'; callout: EnzymeCallout; renderLevel: number }>()
    const outerFeatureInfos: FeatureRenderInfo[] = []
    const glyphReach = featureInlineFontSizePx / 2 + 1
    const textBands: Array<{ start: number; end: number; inner: number; outer: number }> = []
    const placedLeaders: Array<{ position: number; inner: number; outer: number }> = []

    function glyphSpanBp(name: string, labelRadius: number) {
      const width = name.length * featureInlineFontSizePx * 0.56
      const sweep = circularMapSweepRadians(record.topology) * Math.max(labelRadius, 1)
      return (width / Math.max(sweep, 1)) * record.sequence.length
    }

    function textBand(midpoint: number, name: string, labelRadius: number) {
      const span = glyphSpanBp(name, labelRadius)
      return {
        start: midpoint - span / 2,
        end: midpoint + span / 2,
        inner: labelRadius - glyphReach,
        outer: labelRadius + glyphReach,
      }
    }

    function leaderHitsText(
      leader: { position: number; inner: number; outer: number },
      band: { start: number; end: number; inner: number; outer: number },
    ) {
      if (leader.inner - CIRCULAR_LEADER_INK_CLEARANCE_PX >= band.outer) return false
      if (leader.outer + CIRCULAR_LEADER_INK_CLEARANCE_PX <= band.inner) return false
      const pad = (CIRCULAR_LEADER_INK_CLEARANCE_PX / (circularMapSweepRadians(record.topology) * Math.max(band.outer, 1))) * record.sequence.length
      return rangesOverlap(leader.position - pad, leader.position + pad, band.start, band.end)
    }

    for (const info of labelSegments) {
      if (!featureLabelFitsAtRadius(info, mapRadius)) continue
      textBands.push(textBand((info.start + info.end) / 2, featureDisplayName(info.feature), featureRadiusAt(info.level, mapRadius)))
    }
    for (const gap of gapLabelConnectors.values()) {
      const feature = labelableFeatures.find((info) => info.feature.id === gap.featureId)?.feature
      if (!feature) continue
      textBands.push(textBand((gap.start + gap.end) / 2, featureDisplayName(feature), featureRadiusAt(gap.level, mapRadius)))
    }

    radiusFeatures.forEach((info) => {
      const occupied = occupancy.get(info.level * 2) ?? []
      occupied.push({ start: info.start, end: info.end })
      occupancy.set(info.level * 2, occupied)
    })

    const nonArcFeatures = labelSegments.filter((info) => !featureLabelFitsAtRadius(info, mapRadius))
    const nonArcRanked = nonArcFeatures.toSorted(
      (a, b) =>
        featurePriority(a.feature.type) - featurePriority(b.feature.type) ||
        featureSpan(b) - featureSpan(a) ||
        featureDisplayName(a.feature).localeCompare(featureDisplayName(b.feature)),
    )
    // Inward half-row / full-row label fallbacks sit in the row-1 band. When that band is
    // disabled, skip them — send level-0 labels outside with enzymes/primers, or hide them.
    const allowInwardFeatureLabels = featureLevelLimitAt(mapRadius) > 0
    const internalFallbackAllowed = allowInwardFeatureLabels
      ? new Set(nonArcRanked.slice(0, MAX_INNER_FEATURE_LABELS).map((info) => info.segmentId))
      : new Set<string>()

    labelSegments.forEach((info) => {
      if (featureLabelFitsAtRadius(info, mapRadius)) {
        const occupied = occupancy.get(info.level * 2) ?? []
        occupied.push({ start: info.start, end: info.end })
        occupancy.set(info.level * 2, occupied)
        return
      }
      if (!internalFallbackAllowed.has(info.segmentId)) {
        if (
          allowOuterFeatureLabels &&
          (info.level === 0 || info.feature.prioritizeDisplay)
        ) {
          outerFeatureInfos.push(info)
        }
        return
      }
      const candidates = [
        { radialUnits: 0.5, key: info.level * 2 + 1, withLine: false },
        { radialUnits: 1, key: info.level * 2 + 2, withLine: true },
      ]

      for (const candidate of candidates) {
        const label = featureInnerLabelAtRadius(info, candidate.radialUnits, candidate.withLine, mapRadius)
        const occupied = occupancy.get(candidate.key) ?? []
        if (occupied.some((range) => rangesOverlap(label.labelStart, label.labelEnd, range.start, range.end))) continue
        const midpoint = (info.start + info.end) / 2
        const labelRadius = Math.hypot(label.labelPoint.x - centerX, label.labelPoint.y - centerY)
        const band = textBand(midpoint, featureDisplayName(info.feature), labelRadius)
        if (placedLeaders.some((leader) => leaderHitsText(leader, band))) continue
        const leader = label.withLine
          ? {
              position: midpoint,
              inner: Math.hypot(label.leaderEnd.x - centerX, label.leaderEnd.y - centerY),
              outer: Math.hypot(label.anchor.x - centerX, label.anchor.y - centerY),
            }
          : null
        if (leader && textBands.some((existing) => leaderHitsText(leader, existing))) continue
        occupied.push({ start: label.labelStart, end: label.labelEnd })
        occupancy.set(candidate.key, occupied)
        textBands.push(band)
        if (leader) placedLeaders.push(leader)
        layouts.set(info.segmentId, label)
        return
      }

      if (
        allowOuterFeatureLabels &&
        (info.level === 0 || info.feature.prioritizeDisplay)
      ) {
        outerFeatureInfos.push(info)
      }
    })

    return { layouts, outerFeatureInfos, preferredLabelSegmentIds, gapLabelConnectors }
  }

  return {
    featureTrackGapFor,
    featureLevelLimitAt,
    featureRadiusAt,
    featureSpan,
    featureLabelFitsAtRadius,
    featureLabelArcAtRadius,
    featureNoColorLabelBackdropArc,
    featureInnerLabelAtRadius,
    circularRanges,
    rangesOverlap,
    featureSitesForOuterFeatures,
    externalFeatureCandidates,
    routableCombinedCallouts,
    renderedFeaturesAtRadius,
    featureCalloutPlanAtRadius,
  }
}
