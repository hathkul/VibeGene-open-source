import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { enzymeLabelDisplayStyle, enzymeLabelTextClassName, type EnzymePreferences } from '../../domain/enzymePreferences'
import { useEnzymeHoverTooltip } from './useEnzymeHoverTooltip'
import { groupSgRNAFeatures } from '../../domain/sgrna'
import {
  isSgRnaCalloutSite,
  sgRnaCircularBindingRadius,
  sgRnaCircularLeaderAnchor,
  sgRnaMapCalloutLabelFont,
  sgRnaMapDisplaySegments,
  sgRnaMapPamArrowSpan,
  sgRnaVisualSegments,
  SG_RNA_MAP_LABEL_FONT_SIZE_PX,
  SG_RNA_MAP_LABEL_FONT_WEIGHT,
  SG_RNA_MAP_PAM_ARROW_HALF_WIDTH_PX,
} from '../../domain/sgrnaVisualLayout'
import { isOrfFeature } from '../../domain/orfPrediction'
import { CIRCULAR_POLE_GLYPH_CONTACT_ALLOWANCE_PX, conceptLeaderPoints } from './conceptLeaderAttachment'
import { useCircularOverflowScroll } from './useCircularOverflowScroll'
import {
  segmentIntersectsBox,
  type EnzymeCallout,
  type Point,
  DEFAULT_CIRCULAR_VERTICAL_LABEL_GAP_PX,
  clampCircularVerticalLabelGapPx,
} from '../../domain/mapLayout'
import {
  selectEnzymeSitesAllOrNone,
} from '../../domain/enzymeLabelBudget'
import {
  CIRCULAR_FEATURE_HALF_WIDTH_PX,
  CIRCULAR_FEATURE_TRACK_START_PX,
  circularMapTitleFitsInsideRing,
  circularMapFeaturePolicy,
} from '../../domain/circularMapResponsive'
import {
  circularMapAngle,
  circularMapPolarPoint,
  circularMapPositionFromAngle,
  circularMapStartAngle,
  circularMapSweepRadians,
  circularRulerLabelArc,
  circularRulerLabelRadius,
  CIRCULAR_BACKBONE_HALF_WIDTH_PX,
  CIRCULAR_RULER_LABEL_FONT_PX,
} from '../../domain/circularMapGeometry'
import { circularRulerMarkPositions } from '../../domain/mapRulerMarks'
import { estimateLinearInlineFeatureTextWidthPx } from '../../domain/linearFeatureLabels'
import { featureNoColorStripeThickness, isFeatureNoColor } from '../../domain/featureAppearance'
import {
  primerAnneal3PrimePosition,
  primerAnneal5PrimePosition,
  primerBindingToCalloutSite,
} from '../../domain/sequence'
import type { PrimerBinding, RestrictionSite, SequenceFeature, SequenceRecord } from '../../domain/types'
import type { StrandPairSelection } from '../../domain/sequence'
import { featureArrowForPiece, type FeatureArrowDirection } from '../../domain/featureDirectionality'
import {
  assignFeatureLevels,
  constrainCircularFeatureLevels,
  featureDrawableSegments,
  featureGapConnectors,
  featureLevelBand,
  featureTypeHasArrow,
  isRulerTrackFeature,
  type FeatureRenderInfo,
} from './featureRendering'
import {
  CleavageArrowMark,
  EnzymeCalloutLabelText,
  MapCalloutLabelContent,
  SelectedMapCalloutLabel,
  SelectedPrimerMapLabel,
} from './mapComponents'
import { CIRCULAR_ENZYME_LABEL_FAR_PADDING_PX, circularLeaderFacingTextInset, enzymeCalloutMatchesHover, featureCalloutBodyJoin, featureCalloutPaintJoin, mapCalloutLabelParts, mapCalloutLabelWidth, mapCalloutTextOriginX, measureCircularEnzymeLabelWidth } from './mapCalloutLabel'
import {
  circularMapRulerSelectBandPath,
  cleavageArrowsOnSegment,
  contrastTextColor,
  darkThemePrimerColor,
  enzymeSiteCounts,
  featureDisplayName,
  hashString,
  measureTextWidthPx,
  openEnzymeInfoFromCalloutGroup,
  orfCoreColor,
  orfGlowColor,
  primerIsSelectedOnMap,
  primerMapAccentColor,
  restrictionSiteFromCalloutClick,
  restrictionSiteIsSelected,
  resolveEnzymeLabelBudget,
  siteKey,
  sgRnaCalloutSite,
  sgRnaVisualParts,
  type RestrictionSiteList,
  type SelectionRange,
} from './mapPrimitives'
import { BoundedCache } from '../../domain/boundedCache'
import { parseCircularMapDebugOptions, resolveConceptRouterSettings, type CircularMapDebugOptions } from './circularMapDebugOptions'
import {
  buildViewportKey,
  circularLayoutKey,
} from './circularMapRadiusCache'
import {
  resolveCircularMapRadius,
  type CircularMapLayoutCacheEntry,
  type CircularMapRadiusSolveScope,
  type FeatureCalloutLayoutEntry,
  type SolvedCalloutsSnapshot,
} from './circularMapRadiusSolve'
import {
  elapsedMs,
  logRouterProfile,
  routerPerformanceClock,
  translateCircularArcPath,
  type RouterClock,
  type RouterProfileEntry,
} from './circularMapDiagnostics'
import { createCircularMapLayoutHelpers, splitCircularFeatureCallouts, type MapLayoutMode } from './circularMapLayoutHelpers'
import { useConceptRouterMetricsReporter, type ConceptRouterMetricsReport } from './useConceptRouterMetricsReporter'
import { applyConceptRouterStageView } from './conceptRouterStageView'
import { CONCEPT_MINIMUM_RING_RADIUS_PX, prepareConceptGapPreview, type CircularConceptRoutingSettings } from '../../domain/circularConceptRouter'

export type CircularMapDisplaySettings = {
  enzymes: { visible: boolean; showPositions: boolean }
  features: { labelsVisible: boolean; externalLabels: boolean }
  primers: { visible: boolean }
  labelRouting: {
    concept?: Partial<CircularConceptRoutingSettings>
    maxEnzymeSiteLabels: number | null
    maxPrimerSiteLabels: number | null
    showAllPrimers: boolean
  }
  circularVisual?: {
    panelOpen?: boolean
    manualLabelPlacement?: boolean
    outsideLabelFontSizePx?: number
    outsideLabelLeaderGapPx?: number
    verticalLabelRowGapPx?: number
    enzymeFontWeight?: number
    uniqueEnzymeFontWeight?: number
    primerFontWeight?: number
    featureInlineFontSizePx?: number
    featureInlineFontWeight?: number
  }
}

type PrimerCalloutMeta = {
  primerId: string
  color: string
  strand: 'forward' | 'reverse'
  start: number
  end: number
  length: number
  anneal5Prime: number
  anneal3Prime: number
}
const SELECTION_MARKER_HALF_LENGTH = 27
const MAX_PRIORITY_OUTER_FEATURE_LABELS = 50
const MAX_SEQUENCE_FOR_OUTER_FEATURE_LABELS = 20_000
const CIRCULAR_ROUTER_CACHE_VERSION = '2026-11-27-layout-cost'
const CIRCULAR_MAP_CONTENT_PADDING_PX = 10
const CIRCULAR_MAP_BELOW_TITLE_HEIGHT_PX = 54
const CIRCULAR_LEADER_PADDING_REDUCTION = 1.7
const CIRCULAR_FEATURE_BADGE_PADDING_PX = 9
const CIRCULAR_FEATURE_NEAR_BADGE_PADDING_PX = CIRCULAR_FEATURE_BADGE_PADDING_PX / CIRCULAR_LEADER_PADDING_REDUCTION
const CIRCULAR_FEATURE_TOTAL_BADGE_PADDING_PX = CIRCULAR_FEATURE_BADGE_PADDING_PX + CIRCULAR_FEATURE_NEAR_BADGE_PADDING_PX
const CIRCULAR_SELECTED_BADGE_PADDING_PX = 7

function selectedCalloutHighlightBox(
  callout: EnzymeCallout,
  callouts: EnzymeCallout[],
  featureCallouts: Map<string, FeatureCalloutLayoutEntry>,
  viewTop: number,
  viewBottom: number,
) {
  const blockers = [
    ...callouts,
    ...[...featureCallouts.values()].flatMap((layout) => layout.kind === 'outer' ? [layout.callout] : []),
  ]
  const box = callout.box
  let topGrowth = Math.min(2, Math.max(0, box.top - viewTop))
  let bottomGrowth = Math.min(2, Math.max(0, viewBottom - box.bottom))
  for (const other of blockers) {
    if (other === callout) continue
    const overlapsHorizontally = box.left < other.box.right && box.right > other.box.left
    if (!overlapsHorizontally) continue
    if (other.box.bottom <= box.top) {
      topGrowth = Math.min(topGrowth, Math.max(0, (box.top - other.box.bottom) / 2))
    } else if (other.box.top >= box.bottom) {
      bottomGrowth = Math.min(bottomGrowth, Math.max(0, (other.box.top - box.bottom) / 2))
    } else {
      topGrowth = 0
      bottomGrowth = 0
    }
  }
  const topStrip = { left: box.left, right: box.right, top: box.top - topGrowth, bottom: box.top }
  const bottomStrip = { left: box.left, right: box.right, top: box.bottom, bottom: box.bottom + bottomGrowth }
  const otherLeaders = blockers.filter((other) => other !== callout).flatMap((other) => other.segments)
  if (topGrowth > 0 && otherLeaders.some((segment) => segmentIntersectsBox(segment[0], segment[1], topStrip))) topGrowth = 0
  if (bottomGrowth > 0 && otherLeaders.some((segment) => segmentIntersectsBox(segment[0], segment[1], bottomStrip))) bottomGrowth = 0
  return { ...box, top: box.top - topGrowth, bottom: box.bottom + bottomGrowth }
}

// A cold layout costs about 500 ms of router time, and several seconds on a dense map.
// Each viewport size is its own key, so the cache holds enough entries to survive a resize drag or a few open constructs.
const circularMapLayoutCache = new BoundedCache<CircularMapLayoutCacheEntry>(24)

export function PlasmidMap<T extends CircularMapDisplaySettings>({
  mapSize,
  viewportWidth,
  viewportHeight,
  minLocked,
  record,
  restrictionSites,
  primerBindings,
  annotationFeatures,
  displaySettings,
  enzymePreferences,
  selectedRange,
  selectionCutStrandPair,
  selectedFeatureId,
  selectedFeatureIds = [],
  selectedPrimerId,
  selectedPrimerIds = [],
  selectedRestrictionSites = [],
  svgIdScope = 'main',
  onSelect,
  onRangeSelect,
  onExtendToBase,
  onPrimerSelect,
  onRestrictionSelect,
  onEnzymeInfo,
  onFeatureEdit,
  onFeatureOpenAsProtein,
  onPrimerEdit,
  onLayoutModeChange,
  onConceptMetricsChange,
  conceptStageOverride,
  previewGap = null,
  onRenameRecord,
  onEditMapLabel,
}: {
  mapSize: number
  viewportWidth: number
  viewportHeight: number
  minLocked: boolean
  record: SequenceRecord
  restrictionSites: RestrictionSiteList
  primerBindings: PrimerBinding[]
  annotationFeatures: SequenceFeature[]
  displaySettings: T
  enzymePreferences: EnzymePreferences
  selectedRange: SelectionRange | null
  selectionCutStrandPair?: StrandPairSelection | null
  selectedFeatureId: string | null
  selectedFeatureIds?: string[]
  selectedPrimerId: string | null
  selectedPrimerIds?: string[]
  selectedRestrictionSites?: RestrictionSite[]
  /** Prefix for SVG textPath target ids so multiple maps can coexist in the DOM. */
  svgIdScope?: string
  onSelect: (id: string, extendSelection?: boolean, position?: number) => void
  onRangeSelect: (range: SelectionRange) => void
  onExtendToBase?: (position: number) => void
  onPrimerSelect: (primerId: string, extendSelection?: boolean) => void
  onRestrictionSelect: (site: RestrictionSite, extendSelection?: boolean) => void
  onEnzymeInfo: (enzymeName: string) => void
  onFeatureEdit: (id: string) => void
  onFeatureOpenAsProtein?: (id: string) => void
  onPrimerEdit?: (primerId: string) => void
  onLayoutModeChange?: (mode: MapLayoutMode) => void
  onConceptMetricsChange?: (snapshot: ConceptRouterMetricsReport | null) => void
  conceptStageOverride?: CircularMapDebugOptions['conceptStage']
  previewGap?: number | null
  onRenameRecord?: (name: string) => void
  onEditMapLabel?: (label: string) => void
}) {
  const customMapLabel = record.mapLabel?.trim() ? record.mapLabel : ''
  const mapSvgRef = useRef<SVGSVGElement | null>(null)
  const displayedMapLabel = customMapLabel || record.name
  const mapSubtitle = `${record.sequence.length.toLocaleString()} bp ${record.topology}`
  const titleTextWidthEstimate = Math.max(displayedMapLabel.length * 7.4, mapSubtitle.length * 6.4)
  const [editingTitle, setEditingTitle] = useState(false)
  const [hoveredEnzymeName, setHoveredEnzymeName] = useState<string | null>(null)
  const [titleDraft, setTitleDraft] = useState(displayedMapLabel)
  const beginTitleEdit = () => {
    if (!onRenameRecord && !onEditMapLabel) return
    setTitleDraft(displayedMapLabel)
    setEditingTitle(true)
  }
  const commitTitleEdit = () => {
    const trimmed = titleDraft.trim()
    if (trimmed && trimmed !== displayedMapLabel) {
      // When a custom map label is in effect, inline edits update that label;
      // otherwise they rename the file (legacy behavior).
      if (customMapLabel && onEditMapLabel) onEditMapLabel(trimmed)
      else if (onRenameRecord) onRenameRecord(trimmed)
    }
    setEditingTitle(false)
  }
  const cancelTitleEdit = () => setEditingTitle(false)
  const rulerMarks = useMemo(
    () => circularRulerMarkPositions(record.sequence.length),
    [record.sequence.length],
  )
  const enzymeCounts = useMemo(() => enzymeSiteCounts(restrictionSites), [restrictionSites])
  const circularMapDebugOptions = useMemo(
    () => parseCircularMapDebugOptions(typeof window === 'undefined' ? '' : window.location.search),
    [],
  )
  const conceptRuntimeControls = resolveConceptRouterSettings(circularMapDebugOptions, displaySettings.labelRouting.concept)
  const {


    routerBenchmarkEnabled,
    routerProfileEnabled,
    routerDebugEnabled,
  } = circularMapDebugOptions
  const conceptMaxLeaderTurnDegrees = conceptRuntimeControls.maxTurn
  const conceptRingRadiusOffsetPx = conceptRuntimeControls.ringOffset
  const { centerOffsetX: conceptRingCenterOffsetX, centerOffsetY: conceptRingCenterOffsetY,
    minGap: conceptMinRingGapPx, polarShoulderInsetPercent: conceptPolarShoulderInsetPercent, bendBalance: conceptBendBalance } = conceptRuntimeControls
  const conceptStage = conceptStageOverride ?? circularMapDebugOptions.conceptStage
  const outsideLabelFontSizePx = displaySettings.circularVisual?.outsideLabelFontSizePx ?? 12
  const enzymeFontWeight = displaySettings.circularVisual?.enzymeFontWeight ?? 500
  const uniqueEnzymeFontWeight = displaySettings.circularVisual?.uniqueEnzymeFontWeight ?? 700
  const primerFontWeight = displaySettings.circularVisual?.primerFontWeight ?? 500
  const featureInlineFontSizePx = displaySettings.circularVisual?.featureInlineFontSizePx ?? 12
  const featureInlineFontWeight = displaySettings.circularVisual?.featureInlineFontWeight ?? 400
  const circularLabelFontStack = 'system-ui, -apple-system, "Segoe UI", sans-serif'

  const viewportScale = Math.min(viewportWidth, viewportHeight)
  const resolvedEnzymeLabelBudget = useMemo(
    () => displaySettings.labelRouting.maxEnzymeSiteLabels ?? resolveEnzymeLabelBudget(viewportScale),
    [displaySettings.labelRouting.maxEnzymeSiteLabels, viewportScale],
  )
  const prioritizedEnzymeSites = useMemo(
    () =>
      selectEnzymeSitesAllOrNone(restrictionSites, resolvedEnzymeLabelBudget, {
        priorityOrder: enzymePreferences.priorityOrder,
      }),
    [enzymePreferences.priorityOrder, resolvedEnzymeLabelBudget, restrictionSites],
  )
  const mergedEnzymeCallouts = useMemo(() => {
    const byCutTop = new Map<number, RestrictionSite[]>()
    prioritizedEnzymeSites.forEach((site) => {
      const list = byCutTop.get(site.cutTop) ?? []
      list.push(site)
      byCutTop.set(site.cutTop, list)
    })

    const uniqueKeys = new Set<string>()
    const mergedSites = [...byCutTop.entries()]
      .map(([, sitesAtCut]) => {
        const sorted = sitesAtCut.toSorted((a, b) => a.enzyme.name.localeCompare(b.enzyme.name))
        const primary = sorted[0]
        const mergedName = sorted.map((site) => site.enzyme.name).join(', ')
        const mergedSite: RestrictionSite = {
          ...primary,
          enzyme: {
            ...primary.enzyme,
            name: mergedName,
          },
          match: '__enzyme_callout__',
        }
        const isUnique = sorted.every((site) => (enzymeCounts[site.enzyme.name] ?? 0) === 1)
        if (isUnique) uniqueKeys.add(siteKey(mergedSite))
        return mergedSite
      })
      .toSorted((a, b) => a.cutTop - b.cutTop || a.enzyme.name.localeCompare(b.enzyme.name))
    return { sites: mergedSites, uniqueKeys }
  }, [enzymeCounts, prioritizedEnzymeSites])
  const primerCalloutBundle = useMemo(() => {
    if (!displaySettings.primers.visible) {
      return { sites: [] as RestrictionSite[], meta: new Map<string, PrimerCalloutMeta>() }
    }
    const primerSites: RestrictionSite[] = []
    const meta = new Map<string, PrimerCalloutMeta>()
    const primerLimit = displaySettings.labelRouting.showAllPrimers
      ? Number.POSITIVE_INFINITY
      : displaySettings.labelRouting.maxPrimerSiteLabels ?? Number.POSITIVE_INFINITY

    primerBindings.slice(0, primerLimit).forEach((binding, index) => {
      const site = primerBindingToCalloutSite(binding, index)
      primerSites.push(site)
      meta.set(siteKey(site), {
        primerId: binding.primer.id,
        color: binding.primer.color || '#a020f0',
        strand: binding.strand,
        start: binding.start,
        end: binding.end,
        length: Math.max(1, binding.end - binding.start),
        anneal5Prime: primerAnneal5PrimePosition(binding),
        anneal3Prime: primerAnneal3PrimePosition(binding),
      })
    })

    return { sites: primerSites, meta }
  }, [displaySettings.labelRouting.maxPrimerSiteLabels, displaySettings.labelRouting.showAllPrimers, displaySettings.primers.visible, primerBindings])
  const enzymeCalloutSites = mergedEnzymeCallouts.sites
  const uniqueEnzymeCalloutKeys = mergedEnzymeCallouts.uniqueKeys
  const sgRnaCalloutBundle = useMemo(() => {
    const annotations = groupSgRNAFeatures(annotationFeatures)
    const sites = annotations.map(sgRnaCalloutSite)
    return { sites, meta: new Map(sites.map((site, index) => [siteKey(site), annotations[index]!])) }
  }, [annotationFeatures])
  const sgRnaCalloutMeta = sgRnaCalloutBundle.meta
  const primerCalloutSites = useMemo(
    () => [...primerCalloutBundle.sites, ...sgRnaCalloutBundle.sites],
    [primerCalloutBundle.sites, sgRnaCalloutBundle.sites],
  )
  const labeledSites = useMemo(() => [...enzymeCalloutSites, ...primerCalloutSites], [enzymeCalloutSites, primerCalloutSites])
  const showEnzymePositions = displaySettings.enzymes.showPositions
  const outsideLabelLeaderGapPx = displaySettings.circularVisual?.outsideLabelLeaderGapPx ?? 6
  const responsiveMapPolicy = useMemo(
    () => circularMapFeaturePolicy(viewportWidth, viewportHeight),
    [viewportHeight, viewportWidth],
  )
  const primerCalloutMeta = primerCalloutBundle.meta
  const rulerTrackFeatures = useMemo(
    () => annotationFeatures.filter(isRulerTrackFeature),
    [annotationFeatures],
  )
  const sgRnaParts = useMemo(() => sgRnaVisualParts(annotationFeatures), [annotationFeatures])
  const sgRnaMapSegments = useMemo(
    () => sgRnaVisualSegments(groupSgRNAFeatures(annotationFeatures), record.sequence),
    [annotationFeatures, record.sequence],
  )
  const standardAnnotationFeatures = useMemo(
    () => annotationFeatures.filter((feature) => !isOrfFeature(feature) && !isRulerTrackFeature(feature) && !sgRnaParts.has(feature.id)),
    [annotationFeatures, sgRnaParts],
  )
  const orfAnnotationFeatures = useMemo(
    () => annotationFeatures.filter((feature) => isOrfFeature(feature) && !isRulerTrackFeature(feature)),
    [annotationFeatures],
  )
  const allRenderedFeatures = useMemo(
    () => assignFeatureLevels([...standardAnnotationFeatures, ...orfAnnotationFeatures], record.sequence.length),
    [orfAnnotationFeatures, record.sequence.length, standardAnnotationFeatures],
  )
  // Safe pre-layout cap based on the largest radius this policy can select. The final render
  // tightens it once the exact radius is known.
  const visibleLevelLimit = responsiveMapPolicy.featureLevelLimit
  const renderedFeatures = useMemo(
    () =>
      constrainCircularFeatureLevels(
        allRenderedFeatures.filter((feature) => !isOrfFeature(feature.feature)),
        visibleLevelLimit,
        true,
      ),
    [allRenderedFeatures, visibleLevelLimit],
  )
  const orfRenderedFeatures = useMemo(
    () =>
      constrainCircularFeatureLevels(
        allRenderedFeatures.filter((feature) => isOrfFeature(feature.feature)),
        visibleLevelLimit,
        false,
      ),
    [allRenderedFeatures, visibleLevelLimit],
  )
  const layoutMapWidth = Math.max(mapSize, viewportWidth)
  const layoutMapHeight = Math.max(mapSize, viewportHeight)
  const layoutMapSize = Math.max(layoutMapWidth, layoutMapHeight)
  const centerX = layoutMapWidth / 2
  const centerY = layoutMapHeight / 2
  let drawCenterX = centerX
  let drawCenterY = centerY
  const enzymeOuterOffset = 18
  /** Radial offset of primer annealed lines from the circular backbone midline. */
  const PRIMER_RULER_OFFSET_PX = 8
  const nominalFeatureTrackGap = 42
  const allowOuterFeatureLabels = displaySettings.features.externalLabels && record.sequence.length <= MAX_SEQUENCE_FOR_OUTER_FEATURE_LABELS
  const prioritizedOuterFeatureBudget = MAX_PRIORITY_OUTER_FEATURE_LABELS
  const labeledSitesSignature = useMemo(
    () => hashString(labeledSites.map((site) => `${site.match}:${site.enzyme.name}:${site.start}:${site.cutTop}:${site.cutBottom}`).join('|')).toString(16),
    [labeledSites],
  )
  const renderedFeaturesSignature = useMemo(
    () =>
      hashString(
        renderedFeatures
          .map(
            (feature) =>
              `${feature.segmentId}:${feature.level}:${feature.start}:${feature.end}:${featureDisplayName(feature.feature)}:${feature.feature.prioritizeDisplay ? 1 : 0}`,
          )
          .join('|'),
      ).toString(16),
    [renderedFeatures],
  )
  const radiusCacheKey = useMemo(
    () =>
      [
        CIRCULAR_ROUTER_CACHE_VERSION,
        `conceptPolarShoulderInsetPercent=${conceptPolarShoulderInsetPercent}`,
        `conceptBendBalance=${conceptBendBalance}`,
        `conceptPoleGap=${conceptMinRingGapPx}`,
        `conceptCenterOffset=${`${conceptRingCenterOffsetX},${conceptRingCenterOffsetY}`}`,
        `conceptMaxTurn=${conceptMaxLeaderTurnDegrees}`,
        `conceptRingOffset=${conceptRingRadiusOffsetPx}`,
        `record=${record.id}`,
        `title=${hashString(displayedMapLabel).toString(16)}`,
        `updated=${record.updatedAt}`,
        `sequence=${hashString(record.sequence).toString(16)}`,
        `topo=${record.topology}`,
        record.sequence.length,
        mapSize,
        viewportWidth,
        viewportHeight,
        displaySettings.features.labelsVisible ? 'fl1' : 'fl0',
        displaySettings.features.externalLabels ? 'fe1' : 'fe0',
        displaySettings.enzymes.showPositions ? 'ep1' : 'ep0',
        `fs=${displaySettings.circularVisual?.outsideLabelFontSizePx ?? 12}`,
        `leaderGap=${displaySettings.circularVisual?.outsideLabelLeaderGapPx ?? 6}`,
        `rowGap=${clampCircularVerticalLabelGapPx(displaySettings.circularVisual?.verticalLabelRowGapPx)}`,
        `fwE=${displaySettings.circularVisual?.enzymeFontWeight ?? 500}`,
        `fwU=${displaySettings.circularVisual?.uniqueEnzymeFontWeight ?? 700}`,
        `fwP=${displaySettings.circularVisual?.primerFontWeight ?? 500}`,
        `ffs=${displaySettings.circularVisual?.featureInlineFontSizePx ?? 12}`,
        `ffw=${displaySettings.circularVisual?.featureInlineFontWeight ?? 400}`,

        labeledSitesSignature,
        renderedFeaturesSignature,
      ].join('|'),
    [

      conceptMaxLeaderTurnDegrees,
      conceptRingRadiusOffsetPx,
      conceptRingCenterOffsetX,
      conceptRingCenterOffsetY,
      conceptMinRingGapPx,
      conceptBendBalance,
      conceptPolarShoulderInsetPercent,

      displaySettings.enzymes.showPositions,
      displaySettings.features.externalLabels,
      displaySettings.features.labelsVisible,
      displaySettings.circularVisual?.outsideLabelFontSizePx,
      displaySettings.circularVisual?.outsideLabelLeaderGapPx,
      displaySettings.circularVisual?.verticalLabelRowGapPx,
      displaySettings.circularVisual?.enzymeFontWeight,
      displaySettings.circularVisual?.uniqueEnzymeFontWeight,
      displaySettings.circularVisual?.primerFontWeight,
      displaySettings.circularVisual?.featureInlineFontSizePx,
      displaySettings.circularVisual?.featureInlineFontWeight,
      labeledSitesSignature,
      mapSize,

      record.id,
      displayedMapLabel,
      record.updatedAt,
      record.sequence,
      viewportHeight,
      viewportWidth,
      record.topology,
      renderedFeaturesSignature,

    ],
  )

  type ManualLabelPose = {
    connectorEnd: { x: number; y: number }
    elbow: { x: number; y: number }
    x: number
    textAnchor: 'start' | 'end'
  }
  const manualLabelPlacement = displaySettings.circularVisual?.manualLabelPlacement === true
  const manualPlacementEpoch = `${radiusCacheKey}|${viewportWidth}x${viewportHeight}`
  const [manualLabelEpoch, setManualLabelEpoch] = useState(manualPlacementEpoch)
  const [manualLabelPoses, setManualLabelPoses] = useState<Map<string, ManualLabelPose>>(() => new Map())
  const [draggingLabelKey, setDraggingLabelKey] = useState<string | null>(null)
  if (manualPlacementEpoch !== manualLabelEpoch) {
    setManualLabelEpoch(manualPlacementEpoch)
    setManualLabelPoses(new Map())
    setDraggingLabelKey(null)
  }

  const [dragStart, setDragStart] = useState<number | null>(null)
  const [dragEnd, setDragEnd] = useState<number | null>(null)
  const liveRange = dragStart !== null && dragEnd !== null ? { start: dragStart, end: dragEnd } : selectedRange
  const enzymeTooltip = useEnzymeHoverTooltip()
  const selectionOffset = record.topology === 'circular' ? 0 : 7

  function point(position: number, offset = 0, baseRadius = renderRadius) {
    return circularMapPolarPoint(position, record.sequence.length, drawCenterX, drawCenterY, baseRadius, offset, record.topology)
  }

  function featureSpan(info: FeatureRenderInfo) {
    return info.end >= info.start ? info.end - info.start : record.sequence.length - info.start + info.end
  }

  function arcForRange(startPosition: number, endPosition: number, offset = 0, baseRadius = renderRadius) {
    return arcForRangeDirected(startPosition, endPosition, offset, baseRadius, 1)
  }

  function arcForRangeDirected(
    startPosition: number,
    endPosition: number,
    offset = 0,
    baseRadius = renderRadius,
    sweepFlag: 0 | 1 = 1,
    explicitSpan?: number,
  ) {
    const start = point(startPosition, offset, baseRadius)
    const end = point(endPosition, offset, baseRadius)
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

  function selectFromDrag(start: number, end: number) {
    if (start === end) {
      onRangeSelect({ start, end: Math.min(record.sequence.length, start + 1) })
      return
    }
    if (record.topology === 'linear') {
      onRangeSelect(start < end ? { start, end } : { start: end, end: start })
      return
    }
    onRangeSelect({ start, end })
  }

  function clockHand(position: number, className: string) {
    const inner = point(position, selectionOffset - SELECTION_MARKER_HALF_LENGTH)
    const outer = point(position, selectionOffset + SELECTION_MARKER_HALF_LENGTH)
    return <line className={className} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} />
  }

  function featureArrowPoints(info: FeatureRenderInfo, halfWidth = 12, tipPadding = 0, basePadding = 0, side?: 'forward' | 'reverse') {
    const trackRadius = featureRadius(info.level)
    const arrowBases = featureArrowBases(info)
    const pointsRight = side ? side === 'forward' : info.strand === 'forward'
    const tipPosition = pointsRight ? info.end : info.start
    const basePosition = pointsRight ? Math.max(info.start + 1, info.end - arrowBases) : Math.min(info.end - 1, info.start + arrowBases)
    const tip = point(tipPosition, 0, trackRadius)
    const base = point(basePosition, 0, trackRadius)
    const dx = tip.x - base.x
    const dy = tip.y - base.y
    const length = Math.max(1, Math.hypot(dx, dy))
    const ux = dx / length
    const uy = dy / length
    const px = -dy / length
    const py = dx / length
    const paddedTip = { x: tip.x + ux * tipPadding, y: tip.y + uy * tipPadding }
    const paddedBase = { x: base.x - ux * basePadding, y: base.y - uy * basePadding }
    const sideA = { x: paddedBase.x + px * halfWidth, y: paddedBase.y + py * halfWidth }
    const sideB = { x: paddedBase.x - px * halfWidth, y: paddedBase.y - py * halfWidth }
    return { tip: paddedTip, sideA, sideB, base: paddedBase, px, py }
  }

  function featureArrow(info: FeatureRenderInfo, halfWidth = 12, tipPadding = 0, basePadding = 0, side?: 'forward' | 'reverse') {
    const { tip, sideA, sideB } = featureArrowPoints(info, halfWidth, tipPadding, basePadding, side)
    return `${tip.x},${tip.y} ${sideA.x},${sideA.y} ${sideB.x},${sideB.y}`
  }

  function featureArrowOutline(info: FeatureRenderInfo, halfWidth = 12, tipPadding = 0, basePadding = 0, side?: 'forward' | 'reverse') {
    const { tip, sideA, sideB } = featureArrowPoints(info, halfWidth, tipPadding, basePadding, side)
    return `M ${sideA.x} ${sideA.y} L ${tip.x} ${tip.y} L ${sideB.x} ${sideB.y}`
  }

  function featureArrowBases(info: FeatureRenderInfo) {
    const trackRadius = featureRadius(info.level)
    const targetPixels = 16
    return Math.max(1, Math.round((targetPixels / (circularMapSweepRadians(record.topology) * trackRadius)) * record.sequence.length))
  }

  function featureDrawableArrow(info: FeatureRenderInfo): FeatureArrowDirection {
    if (!info.feature.directionality && !featureTypeHasArrow(info.feature.type)) return 'none'
    const arrow = featureArrowForPiece(info)
    return arrow !== 'none' && featureSpan(info) < featureArrowBases(info) * 2 ? 'none' : arrow
  }

  function featureBodyArc(info: FeatureRenderInfo, arrow: FeatureArrowDirection) {
    if (arrow === 'none') return arcForRange(info.start, info.end, 0, featureRadius(info.level))

    const arrowBases = featureArrowBases(info)
    const bodyStart = arrow === 'reverse' || arrow === 'both' ? Math.min(info.end - 1, info.start + arrowBases) : info.start
    const bodyEnd = arrow === 'forward' || arrow === 'both' ? Math.max(info.start + 1, info.end - arrowBases) : info.end
    return arcForRange(bodyStart, bodyEnd, 0, featureRadius(info.level))
  }

  // Builds a single closed outline for a feature body (with optional arrowhead) as an
  // annular sector of constant width. Using one path for both orientations guarantees the
  // same body width and a border that wraps every edge (arcs and radial caps) at a uniform
  // thickness. The arrowhead flares out to flaps (shoulders) wider than the shaft, but is
  // part of the same path so the border stays continuous with no bumps at the joints.
  function featureBandPath(info: FeatureRenderInfo, halfWidth: number, arrow: FeatureArrowDirection) {
    const trackRadius = featureRadius(info.level)
    const rOuter = trackRadius + halfWidth
    const rInner = trackRadius - halfWidth
    const flapWidth = halfWidth + 4.25
    const length = record.sequence.length
    const sweep = circularMapSweepRadians(record.topology)
    const arrowBases = arrow !== 'none' ? featureArrowBases(info) : 0

    let bodyStart = info.start
    let bodyEnd = info.end
    if (arrow === 'reverse' || arrow === 'both') bodyStart = Math.min(info.end - 1, info.start + arrowBases)
    if (arrow === 'forward' || arrow === 'both') bodyEnd = Math.max(info.start + 1, info.end - arrowBases)

    const bodySpan = Math.max(0, bodyEnd - bodyStart)
    const largeArc = (bodySpan / length) * sweep > Math.PI ? 1 : 0
    const outerStart = point(bodyStart, halfWidth, trackRadius)
    const outerEnd = point(bodyEnd, halfWidth, trackRadius)
    const innerStart = point(bodyStart, -halfWidth, trackRadius)
    const innerEnd = point(bodyEnd, -halfWidth, trackRadius)

    if (arrow === 'none') {
      return `M ${outerStart.x} ${outerStart.y} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y} L ${innerEnd.x} ${innerEnd.y} A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y} Z`
    }

    if (arrow === 'both') {
      const startFlapOuter = point(bodyStart, flapWidth, trackRadius)
      const startFlapInner = point(bodyStart, -flapWidth, trackRadius)
      const startTip = point(info.start, 0, trackRadius)
      const endFlapOuter = point(bodyEnd, flapWidth, trackRadius)
      const endFlapInner = point(bodyEnd, -flapWidth, trackRadius)
      const endTip = point(info.end, 0, trackRadius)
      return `M ${outerStart.x} ${outerStart.y} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y} L ${endFlapOuter.x} ${endFlapOuter.y} L ${endTip.x} ${endTip.y} L ${endFlapInner.x} ${endFlapInner.y} L ${innerEnd.x} ${innerEnd.y} A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y} L ${startFlapInner.x} ${startFlapInner.y} L ${startTip.x} ${startTip.y} L ${startFlapOuter.x} ${startFlapOuter.y} Z`
    }

    if (arrow === 'forward') {
      const flapOuter = point(bodyEnd, flapWidth, trackRadius)
      const flapInner = point(bodyEnd, -flapWidth, trackRadius)
      const tip = point(info.end, 0, trackRadius)
      return `M ${outerStart.x} ${outerStart.y} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y} L ${flapOuter.x} ${flapOuter.y} L ${tip.x} ${tip.y} L ${flapInner.x} ${flapInner.y} L ${innerEnd.x} ${innerEnd.y} A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y} Z`
    }

    const flapOuter = point(bodyStart, flapWidth, trackRadius)
    const flapInner = point(bodyStart, -flapWidth, trackRadius)
    const tip = point(info.start, 0, trackRadius)
    return `M ${outerStart.x} ${outerStart.y} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y} L ${innerEnd.x} ${innerEnd.y} A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y} L ${flapInner.x} ${flapInner.y} L ${tip.x} ${tip.y} L ${flapOuter.x} ${flapOuter.y} Z`
  }

  const mapLayoutHelpers = useMemo(() => {
    function circularCalloutFontLocal(site: RestrictionSite) {
      if (site.match === '__feature_callout__') {
        return `750 ${outsideLabelFontSizePx + 2}px ${circularLabelFontStack}`
      }
      if (isSgRnaCalloutSite(site)) {
        return sgRnaMapCalloutLabelFont(circularLabelFontStack)
      }
      if (site.match.startsWith('__primer_callout__')) {
        return `${Math.max(400, primerFontWeight)} ${outsideLabelFontSizePx}px ${circularLabelFontStack}`
      }
      const style = enzymeLabelDisplayStyle(site, enzymePreferences, enzymeCounts)
      const weight = style.bold ? uniqueEnzymeFontWeight : enzymeFontWeight
      return `${weight} ${outsideLabelFontSizePx}px ${circularLabelFontStack}`
    }
    function circularCalloutPaddingSides(site: RestrictionSite) {
      if (site.match === '__feature_callout__') return {
        near: CIRCULAR_FEATURE_NEAR_BADGE_PADDING_PX,
        far: CIRCULAR_FEATURE_BADGE_PADDING_PX,
      }
      if (isSgRnaCalloutSite(site)) return { near: 0, far: 6 }
      return {
        near: outsideLabelLeaderGapPx,
        far: site.match.startsWith('__primer_callout__') ? 12 : CIRCULAR_ENZYME_LABEL_FAR_PADDING_PX,
      }
    }
    function circularCalloutPaddingLocal(site: RestrictionSite) {
      if (site.match === '__feature_callout__') return CIRCULAR_FEATURE_TOTAL_BADGE_PADDING_PX
      const { near, far } = circularCalloutPaddingSides(site)
      return near + far
    }
    function circularCalloutTextWidthLocal(site: RestrictionSite, label: string) {
      const fallback = site.match === '__feature_callout__'
        ? 6.8
        : isSgRnaCalloutSite(site)
          ? 6.2
          : site.match.startsWith('__primer_callout__')
            ? 7
            : 6
      const font = circularCalloutFontLocal(site)
      const measure = (text: string) => measureTextWidthPx(text, font, fallback)
      if (site.match === '__feature_callout__' || isSgRnaCalloutSite(site)) return measure(label)
      if (site.match.startsWith('__primer_callout__')) return mapCalloutLabelWidth(label, 'primer', measure)
      return measureCircularEnzymeLabelWidth(
        label,
        font,
        enzymeLabelDisplayStyle(site, enzymePreferences, enzymeCounts).italic,
        measureTextWidthPx,
        fallback,
      )
    }
    return createCircularMapLayoutHelpers({
      record,
      centerX,
      centerY,
      responsiveMapPolicy,
      featureTrackStart: CIRCULAR_FEATURE_TRACK_START_PX,
      nominalFeatureTrackGap,
      renderedFeatures,
      featureInlineFontSizePx,
      displaySettings,
      allowOuterFeatureLabels,


      conceptMinInteriorDegrees: 180 - conceptMaxLeaderTurnDegrees,
      conceptRingRadiusOffsetPx,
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
      circularCalloutPadding: circularCalloutPaddingLocal,
      circularVerticalLabelGapPx: DEFAULT_CIRCULAR_VERTICAL_LABEL_GAP_PX,
      circularCalloutTextWidth: circularCalloutTextWidthLocal,
      includeViolationDetails: routerDebugEnabled,
      renderedCalloutAnchor: (callout, ringCenter, mapRadius) => {
        const primer = primerCalloutMeta.get(siteKey(callout.site))
        if (primer) {
          return circularMapPolarPoint(
            primer.anneal5Prime, record.sequence.length, ringCenter.x, ringCenter.y,
            primer.strand === 'forward' ? mapRadius + PRIMER_RULER_OFFSET_PX : mapRadius - PRIMER_RULER_OFFSET_PX,
            0, record.topology,
          )
        }
        const guide = sgRnaCalloutMeta.get(siteKey(callout.site))
        return guide
          ? sgRnaCircularLeaderAnchor(guide, record.sequence.length, ringCenter.x, ringCenter.y, mapRadius, record.topology)
          : callout.anchor
      },
    })
  }, [
    allowOuterFeatureLabels,
    centerX,
    centerY,

    conceptMaxLeaderTurnDegrees,
    conceptRingRadiusOffsetPx,
    conceptRingCenterOffsetX,
    conceptRingCenterOffsetY,
    conceptMinRingGapPx,
    conceptBendBalance,
    conceptPolarShoulderInsetPercent,

    displaySettings,
    circularLabelFontStack,
    enzymeCalloutSites,
    enzymeCounts,
    enzymeFontWeight,
    enzymeOuterOffset,
    enzymePreferences,
    featureInlineFontSizePx,
    layoutMapHeight,
    layoutMapSize,
    layoutMapWidth,
    nominalFeatureTrackGap,
    outsideLabelFontSizePx,
    outsideLabelLeaderGapPx,
    primerCalloutSites,
    primerCalloutMeta,
    primerFontWeight,
    prioritizedOuterFeatureBudget,
    record,
    renderedFeatures,
    responsiveMapPolicy,
    routerDebugEnabled,
    routerProfileEnabled,
    showEnzymePositions,
    sgRnaCalloutMeta,
    uniqueEnzymeFontWeight,
  ])

  const radiusSolve = useMemo(() => {
    // Timing is diagnostic output for the router dashboard, so it intentionally samples wall time during layout computation.
    // eslint-disable-next-line react-hooks/purity
    const executionStartedAt = performance.now()
    const scope: CircularMapRadiusSolveScope = {
      viewportWidth,
      viewportHeight,
      mapSize,
      minLocked,
      radiusCacheKey,
      cachedLayout: (key) => circularMapLayoutCache.get(key),
      hardMinRadius: responsiveMapPolicy.hardMinRadius,
      mapLayoutHelpers,
      routerProfileEnabled,
      layoutMapWidth,
      layoutMapHeight,
      sequenceLength: record.sequence.length,
    }
    const solved = resolveCircularMapRadius(scope, null)
    // eslint-disable-next-line react-hooks/purity -- diagnostic timing only
    const radiusSolveDurationMs = performance.now() - executionStartedAt
    return {
      ...solved,
      radiusSolveDurationMs,
      radiusSolveCacheHit: solved.layoutCacheHit === true,
      profile(clock: RouterClock) {
        return resolveCircularMapRadius(scope, clock, true)
      },
    }
  }, [layoutMapHeight, layoutMapWidth, mapLayoutHelpers, mapSize, minLocked, radiusCacheKey, record.sequence.length, responsiveMapPolicy.hardMinRadius, routerProfileEnabled, viewportHeight, viewportWidth])
  const radiusSearchSnapshot = radiusSolve.radiusSearchSnapshot
  const {
    featureRadiusAt,
    featureLabelFitsAtRadius,
    featureLabelArcAtRadius,
    featureNoColorLabelBackdropArc,
    featureLevelLimitAt,
  } = mapLayoutHelpers
  function featureRadius(level: number) {
    return featureRadiusAt(level, radius)
  }
  function featureLabelFits(info: FeatureRenderInfo) {
    return featureLabelFitsAtRadius(info, radius)
  }
  function featureLabelArc(info: FeatureRenderInfo) {
    return featureLabelArcAtRadius(info, featureRadius(info.level), { x: drawCenterX, y: drawCenterY })
  }


  const rulerBandHalfWidth = rulerTrackFeatures.length > 0 ? 10 : 3
  const rulerInnerEdgeOffset = -rulerBandHalfWidth
  const rulerTickLength = 6
  // Origin mark: start on the outer duplex ring, cross the inner ring, end ~2× a regular tick inward.
  const originNotchLength = 2 * rulerTickLength
  const originNotchOuterOffset = rulerBandHalfWidth

  const priorCommittedRadiusSolve = useRef<typeof radiusSolve | null>(null)
  const layoutBundle = useMemo(() => {
    // Timing is diagnostic output for the router dashboard, so it intentionally samples wall time during layout computation.
    // eslint-disable-next-line react-hooks/purity
    const finalLayoutStartedAt = performance.now()
    // This prior-commit comparison is diagnostic metadata; the ref is updated in a layout effect after every commit.
    // eslint-disable-next-line react-hooks/refs
    const radiusSolveReused = priorCommittedRadiusSolve.current === radiusSolve
    const radiusSolveDurationMs = radiusSolveReused ? 0 : radiusSolve.radiusSolveDurationMs
    const {
      featureCalloutPlanAtRadius,
      routableCombinedCallouts,
      renderedFeaturesAtRadius,
      featureLevelLimitAt,
      rangesOverlap,
    } = mapLayoutHelpers
    const solvedRadius = radiusSearchSnapshot?.radius ?? radiusSolve.radius
      function featureCalloutLayouts(
        profileClock: RouterClock | null = null,
        radiusSearchSnapshot: SolvedCalloutsSnapshot | null = null,
      ) {
        const profileEntries: RouterProfileEntry[] = []
        const planStarted = profileClock ? profileClock.now() : 0
        const plan = featureCalloutPlanAtRadius(solvedRadius)
        const { layouts, preferredLabelSegmentIds, gapLabelConnectors } = plan
        const radiusFeatures = renderedFeaturesAtRadius(solvedRadius)
        const outerFeatureInfos = radiusSearchSnapshot?.conceptFeaturePlanPinned
          ? radiusSearchSnapshot.outerFeatureInfos : plan.outerFeatureInfos
        if (radiusSearchSnapshot?.conceptFeaturePlanPinned) {
          // Keep the outer-label selection that produced the cycle winner;
          // use the final radius for all interior label and feature geometry.
          const pinnedSegments = new Map(outerFeatureInfos.map((info) => [info.feature.id, info.segmentId]))
          for (const info of radiusFeatures) {
            const pinnedSegment = pinnedSegments.get(info.feature.id)
            if (pinnedSegment === undefined) continue
            layouts.delete(info.segmentId)
            if (info.segmentId !== pinnedSegment) preferredLabelSegmentIds.delete(info.segmentId)
          }
          for (const info of outerFeatureInfos) {
            preferredLabelSegmentIds.add(info.segmentId)
            gapLabelConnectors.delete(info.feature.id)
          }
        }
        if (routerProfileEnabled) {
          profileEntries.push({
            step: 'featureCalloutPlanAtRadius',
            ms: elapsedMs(profileClock, planStarted),
            details: `outerFeatureInfos=${outerFeatureInfos.length} renderedFeatures=${radiusFeatures.length}`,
          })
        }

        let enzymeCallouts: EnzymeCallout[]
        let snapshotRouted: SolvedCalloutsSnapshot['routed']
        let outerFeaturesComplete = true
        let featureBodyLevels = new Map<string, number>()
        const solvedSnapshot =
          radiusSearchSnapshot?.cacheKey === radiusCacheKey &&
          radiusSearchSnapshot.radius === solvedRadius
            ? radiusSearchSnapshot
            : null

        if (outerFeatureInfos.length) {
          const outerStarted = profileClock ? profileClock.now() : 0
          const bodyOccupancy = new Map<number, Array<{ start: number; end: number }>>()
          radiusFeatures
            .filter((info) => !outerFeatureInfos.some((outerInfo) => outerInfo.segmentId === info.segmentId))
            .forEach((info) => {
              const occupied = bodyOccupancy.get(info.level) ?? []
              occupied.push({ start: info.start, end: info.end })
              bodyOccupancy.set(info.level, occupied)
            })
          const externalLevels = new Map<string, number>()
          const bodyLevelCap = featureLevelLimitAt(solvedRadius)
          outerFeatureInfos
            .toSorted((a, b) => a.start - b.start || b.end - a.end)
            .forEach((info) => {
              let resolvedLevel = 0
              while (
                resolvedLevel <= bodyLevelCap &&
                (bodyOccupancy.get(resolvedLevel) ?? []).some((range) => rangesOverlap(info.start, info.end, range.start, range.end))
              ) {
                resolvedLevel += 1
              }
              // No free ring within the cap — omit rather than stacking onto the last row.
              if (resolvedLevel > bodyLevelCap) return
              const occupied = bodyOccupancy.get(resolvedLevel) ?? []
              occupied.push({ start: info.start, end: info.end })
              bodyOccupancy.set(resolvedLevel, occupied)
              externalLevels.set(info.segmentId, resolvedLevel)
            })
          featureBodyLevels = externalLevels

          const placeableOuterFeatureInfos = outerFeatureInfos.filter((info) => externalLevels.has(info.segmentId))
          outerFeaturesComplete = placeableOuterFeatureInfos.length === outerFeatureInfos.length
          const sameOuterFeatureInfos = Boolean(
            solvedSnapshot &&
            solvedSnapshot.outerFeatureInfos.length === placeableOuterFeatureInfos.length &&
            solvedSnapshot.outerFeatureInfos.every((info, index) => info.segmentId === placeableOuterFeatureInfos[index]?.segmentId),
          )
          const reusedSolvedOuter = Boolean(solvedSnapshot && sameOuterFeatureInfos)
          const routed = reusedSolvedOuter && solvedSnapshot
            ? solvedSnapshot.routed
            : routableCombinedCallouts(placeableOuterFeatureInfos, solvedRadius, profileEntries, profileClock)
          snapshotRouted = routed
          const combinedCallouts = routed.callouts
          const splitCallouts = splitCircularFeatureCallouts(combinedCallouts, routed.baseSiteCount, routed.candidates)
          splitCallouts.featureCallouts.forEach(({ info, callout }) => {
            const renderLevel = externalLevels.get(info.segmentId)
            if (renderLevel === undefined) return
            layouts.set(info.segmentId, { kind: 'outer', callout, renderLevel })
          })
          enzymeCallouts = splitCallouts.baseCallouts
          if (routerProfileEnabled) {
            profileEntries.push({
              step: 'featureCalloutLayouts.outerPlacement',
              ms: elapsedMs(profileClock, outerStarted),
              details: `externalPlaced=${splitCallouts.featureCallouts.length}${reusedSolvedOuter ? ' reusedFromRadius=1' : ''}`,
            })
          }
        } else {
          const directStarted = profileClock ? profileClock.now() : 0
          snapshotRouted = solvedSnapshot?.routed ??
            routableCombinedCallouts([], solvedRadius, profileEntries, profileClock)
          enzymeCallouts = snapshotRouted.callouts
          if (routerProfileEnabled) {
            profileEntries.push({
              step: 'featureCalloutLayouts.directEnzymeLayout',
              ms: elapsedMs(profileClock, directStarted),
              details: `enzymeCallouts=${enzymeCallouts.length} mode=${snapshotRouted.mode}${solvedSnapshot ? ' reusedFromRadius=1' : ''}`,
            })
          }
        }

        const layoutSolvedCallouts: SolvedCalloutsSnapshot = {
          cacheKey: radiusCacheKey,
          radius: solvedRadius,
          outerFeatureInfos,
          routed: snapshotRouted,
        }

        const ringDx = (snapshotRouted.ringCenterX ?? centerX) - centerX
        const ringDy = (snapshotRouted.ringCenterY ?? centerY) - centerY
        if (ringDx !== 0 || ringDy !== 0) {
          layouts.forEach((layout, key) => {
            if (layout.kind === 'inner') {
              layouts.set(key, {
                ...layout,
                anchor: { x: layout.anchor.x + ringDx, y: layout.anchor.y + ringDy },
                labelPoint: { x: layout.labelPoint.x + ringDx, y: layout.labelPoint.y + ringDy },
                leaderEnd: { x: layout.leaderEnd.x + ringDx, y: layout.leaderEnd.y + ringDy },
                labelPath: translateCircularArcPath(layout.labelPath, ringDx, ringDy),
              })
            }
          })
        }

        const finalConceptMetrics = snapshotRouted.conceptMetrics
        const radiusSolveSummary = radiusSearchSnapshot?.routed.conceptMetrics?.radiusSolve
        return {
          featureCallouts: layouts,
          featureBodyLevels,
          preferredLabelSegmentIds,
          gapLabelConnectors,
          enzymeCallouts,
          hasOuterFeatureCallouts: outerFeatureInfos.length > 0,
          mode: snapshotRouted.mode,
          routerInvalid: snapshotRouted.strictInvalid,
          routerGeometryViolation: snapshotRouted.nonBoundsGeometryViolation,
          routerComplete: outerFeaturesComplete &&
            snapshotRouted.callouts.length === snapshotRouted.baseSiteCount + snapshotRouted.candidates.length,
          profileEntries,
          ringCenterX: snapshotRouted.ringCenterX,
          ringCenterY: snapshotRouted.ringCenterY,
          conceptMetrics: finalConceptMetrics
            ? { ...finalConceptMetrics, radiusSolve: radiusSolveSummary ?? finalConceptMetrics.radiusSolve }
            : undefined,
          solvedCallouts: layoutSolvedCallouts,
        }
      }

    const profile = (clock: RouterClock) => featureCalloutLayouts(clock, radiusSearchSnapshot)

    const viewportKey = buildViewportKey(viewportWidth, viewportHeight, mapSize, minLocked)
    const cacheKey = circularLayoutKey(radiusCacheKey, viewportKey)
    const cachedEntry = circularMapLayoutCache.get(cacheKey)
    const cachedLayout = cachedEntry?.radius === solvedRadius ? cachedEntry.baseLayouts : null
    if (cachedLayout) {
      return {
        baseLayouts: cachedLayout,
        solvedCallouts: cachedEntry?.solvedCallouts,
        cachePayload: null as CircularMapLayoutCacheEntry | null,
        profile,
        finalLayoutCacheHit: true,
        execution: {
          // eslint-disable-next-line react-hooks/purity -- diagnostic timing only
          durationMs: radiusSolveDurationMs + (performance.now() - finalLayoutStartedAt),
          scope: 'radius solve + final layout construction' as const,
          radiusSolveCacheHit: radiusSolve.radiusSolveCacheHit,
          radiusSolveReused,
          finalLayoutCacheHit: true,
        },
      }
    }

    const result = featureCalloutLayouts(null, radiusSearchSnapshot)
    const { solvedCallouts, ...rawBaseLayouts } = result
    const baseLayouts = rawBaseLayouts
    const cachePayload: CircularMapLayoutCacheEntry | null = solvedCallouts
      ? {
          radiusCacheKey,
          viewportKey,
          radius: solvedRadius,
          solvedCallouts,
          baseLayouts,
        }
      : null
    return {
      baseLayouts,
      solvedCallouts,
      cachePayload,
      profile,
      finalLayoutCacheHit: false,
      execution: {
        // eslint-disable-next-line react-hooks/purity -- diagnostic timing only
        durationMs: radiusSolveDurationMs + (performance.now() - finalLayoutStartedAt),
        scope: 'radius solve + final layout construction' as const,
        radiusSolveCacheHit: radiusSolve.radiusSolveCacheHit,
        radiusSolveReused,
        finalLayoutCacheHit: false,
      },
    }
  }, [centerX, centerY, mapLayoutHelpers, mapSize, minLocked, radiusCacheKey, radiusSearchSnapshot, radiusSolve, routerProfileEnabled, viewportHeight, viewportWidth])

  const conceptRoute = layoutBundle.solvedCallouts?.routed
  const conceptMetrics = conceptRoute?.conceptMetrics
  const selectedConceptStage = conceptMetrics?.stages?.[conceptStage]
  const previewActive = previewGap !== null
  const previewAtGap = useMemo(() => previewActive && selectedConceptStage && conceptMetrics
    ? prepareConceptGapPreview(selectedConceptStage, conceptMetrics.layoutDimensions, conceptMaxLeaderTurnDegrees, conceptMinRingGapPx,
      CONCEPT_MINIMUM_RING_RADIUS_PX, conceptMetrics.referenceRadiusLocked ? CONCEPT_MINIMUM_RING_RADIUS_PX : undefined)
    : null, [conceptMaxLeaderTurnDegrees, conceptMetrics, conceptMinRingGapPx, previewActive, selectedConceptStage])
  const gapPreview = useMemo(() => previewGap !== null && previewAtGap
    ? { stage: previewAtGap(previewGap), gap: previewGap }
    : undefined, [previewAtGap, previewGap])
  const committedRadius = selectedConceptStage?.ringRadius ?? radiusSolve.radius
  const radius = gapPreview?.stage.ringRadius ?? committedRadius
  // Sit beside the notch, inward of the ring: middle baseline would otherwise bury half a letter in the ruler.
  const rulerLabelRadius = circularRulerLabelRadius(radius, rulerInnerEdgeOffset, rulerTickLength)
  const baseLayouts = useMemo(() => {
    const base = layoutBundle.baseLayouts
    return conceptRoute ? applyConceptRouterStageView(base, conceptRoute, conceptStage, gapPreview) : base
  }, [conceptRoute, conceptStage, gapPreview, layoutBundle.baseLayouts])
  useLayoutEffect(() => { priorCommittedRadiusSolve.current = radiusSolve }, [radiusSolve])
  const conceptMetricsComputation = useMemo(() => ({ layoutBundle, conceptStage, gapPreview }), [layoutBundle, conceptStage, gapPreview])
  useConceptRouterMetricsReporter(
    conceptMetricsComputation,
    {
      metrics: baseLayouts.conceptMetrics ? {
        ...baseLayouts.conceptMetrics,
        execution: layoutBundle.execution,
      } : null,
      route: baseLayouts.mode,
      placementFailure: baseLayouts.routerInvalid,
      callouts: baseLayouts.conceptMetrics?.stages?.[conceptStage]?.callouts.length ?? baseLayouts.enzymeCallouts.length,
      mapViewport: { width: viewportWidth, height: viewportHeight },
    },
    onConceptMetricsChange,
  )

  useLayoutEffect(() => {
    const payload = layoutBundle.cachePayload
    if (payload) circularMapLayoutCache.set(circularLayoutKey(payload.radiusCacheKey, payload.viewportKey), payload)
  }, [layoutBundle.cachePayload])

  useLayoutEffect(() => {
    if (!routerProfileEnabled && !routerBenchmarkEnabled) return
    const clock = routerPerformanceClock()
    if (routerProfileEnabled) {
      const prioritizeStarted = clock.now()
      const selected = selectEnzymeSitesAllOrNone(restrictionSites, resolvedEnzymeLabelBudget, {
        priorityOrder: enzymePreferences.priorityOrder,
      })
      logRouterProfile(`prioritize labels=${selected.length}`, [
        {
          step: 'prioritizedEnzymeSites',
          ms: elapsedMs(clock, prioritizeStarted),
          details: `inputSites=${restrictionSites.length} budget=${resolvedEnzymeLabelBudget} allOrNone=1`,
        },
      ])
    }
    const radiusProfileStarted = clock.now()
    const radiusProfileRun = radiusSolve.profile(clock)
    const radiusProfileMs = elapsedMs(clock, radiusProfileStarted)
    const layoutStarted = clock.now()
    const layoutResult = layoutBundle.profile(clock)
    if (routerBenchmarkEnabled) {
      console.info(
        `[router][js] ${elapsedMs(clock, layoutStarted).toFixed(2)}ms | labels=${layoutResult.enzymeCallouts.length} | mapSize=${mapSize}`,
      )
    }
    if (routerProfileEnabled) {
      // The detailed profile contains nested totals; time the complete passes separately
      // instead of summing those entries for an end-to-end measurement.
      console.info('[router][application-timing]', JSON.stringify({
        viewport: [viewportWidth, viewportHeight], radiusMs: radiusProfileMs,
        finalLayoutMs: elapsedMs(clock, layoutStarted),
      }))
      logRouterProfile(`js mapSize=${mapSize} labels=${layoutResult.enzymeCallouts.length}`, [
        ...radiusProfileRun.radiusProfile,
        ...layoutResult.profileEntries,
        {
          step: 'baseLayouts.total',
          ms: elapsedMs(clock, layoutStarted),
          details: `radius=${Math.round(committedRadius)} outerFeatureCallouts=${layoutResult.hasOuterFeatureCallouts ? 1 : 0}`,
        },
        {
          step: 'baseLayouts.viewport',
          ms: 0,
          details: `viewport=${viewportWidth}x${viewportHeight} mode=${layoutResult.mode}`,
        },
      ])
    }
  }, [committedRadius, enzymePreferences.priorityOrder, layoutBundle, mapSize, radiusSolve, routerBenchmarkEnabled, routerProfileEnabled, restrictionSites, resolvedEnzymeLabelBudget, viewportHeight, viewportWidth])

  const featureCallouts = baseLayouts.featureCallouts
  const enzymeCallouts = baseLayouts.enzymeCallouts
  const mapLayoutMode = baseLayouts.mode
  useEffect(() => {
    onLayoutModeChange?.(mapLayoutMode)
  }, [mapLayoutMode, onLayoutModeChange])
  const effectiveFeatureLevelLimit = featureLevelLimitAt(radius)
  // Keep this memoized render projection; React Compiler cannot preserve the existing feature-array ownership.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const mapRenderedFeatures = useMemo(() => {
    const standard = constrainCircularFeatureLevels(
      renderedFeatures,
      effectiveFeatureLevelLimit,
      true,
    )
    const orfs = constrainCircularFeatureLevels(
      orfRenderedFeatures,
      effectiveFeatureLevelLimit,
      false,
    )
    return [...standard, ...orfs]
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- preserve the memoized render projection for these derived collections
  }, [effectiveFeatureLevelLimit, orfRenderedFeatures, renderedFeatures])

  const renderRadius = radius
  const ringDrawCenterX = baseLayouts.ringCenterX ?? centerX
  const ringDrawCenterY = baseLayouts.ringCenterY ?? centerY
  const renderCanvasCenterX = baseLayouts.conceptMetrics?.center.x ?? centerX
  drawCenterX = ringDrawCenterX
  drawCenterY = ringDrawCenterY
  const mapFeatureGapLinks = useMemo(
    () =>
      // Product Vector/Insert highlights: hide exon gap dashes that read like “(in frame with …)” spills.
      rulerTrackFeatures.length > 0
        ? []
        : featureGapConnectors(mapRenderedFeatures.filter((feature) => !sgRnaParts.has(feature.feature.id)), record.sequence.length),
    [mapRenderedFeatures, record.sequence.length, rulerTrackFeatures.length, sgRnaParts],
  )
  // Distance from the ring center to the innermost drawn content. Title placement depends on this
  // (ring size + actual feature rows / inward labels) and never on viewport height, so shrinking
  // the window vertically without changing the ring keeps the name centered.
  const innerContentRadius = (() => {
    let inner = renderRadius
    for (const feature of mapRenderedFeatures) {
      const band = featureLevelBand(feature.level)
      inner = Math.min(inner, featureRadius(band) - CIRCULAR_FEATURE_HALF_WIDTH_PX)
    }
    featureCallouts.forEach((layout) => {
      if (layout.kind !== 'inner') return
      const dx = layout.labelPoint.x - ringDrawCenterX
      const dy = layout.labelPoint.y - ringDrawCenterY
      inner = Math.min(inner, Math.hypot(dx, dy) - featureInlineFontSizePx)
    })
    return inner
  })()
  const titleInsideCircle = circularMapTitleFitsInsideRing({
    innerContentRadius,
    titleWidth: titleTextWidthEstimate,
  })
  const canvas = (() => {
    const bounds = baseLayouts.conceptMetrics?.layoutDimensions
    let bottom = ringDrawCenterY + renderRadius + CIRCULAR_BACKBONE_HALF_WIDTH_PX
    const include = (callout: EnzymeCallout) => {
      bottom = Math.max(bottom, callout.box.bottom, callout.anchor.y, callout.elbow.y, callout.connectorEnd.y)
    }
    enzymeCallouts.forEach(include)
    featureCallouts.forEach((layout) => {
      if (layout.kind === 'outer') include(layout.callout)
    })
    bottom += CIRCULAR_MAP_CONTENT_PADDING_PX
    const heightWithTitle = bottom + (titleInsideCircle ? 0 : CIRCULAR_MAP_BELOW_TITLE_HEIGHT_PX)
    if (mapLayoutMode === 'arcOverflow' && bounds) {
      return { width: bounds.width, height: Math.max(bounds.height, Math.ceil(heightWithTitle)), contentBottom: bottom }
    }
    return { width: layoutMapWidth, height: layoutMapHeight, contentBottom: bottom }
  })()
  const svgPixelWidth = canvas.width
  const svgPixelHeight = canvas.height
  const svgViewBox = `0 0 ${canvas.width} ${canvas.height}`
  // This status describes the validated routing snapshot. Manual placements have independent geometry.
  const routerSelectionStatus = manualLabelPoses.size
    ? 'unverified-override'
    : !baseLayouts.routerComplete
      ? 'incomplete-fallback'
      : baseLayouts.routerInvalid
        ? baseLayouts.routerGeometryViolation === false ? 'placement-fallback' : 'invalid-fallback'
        : mapLayoutMode === 'arcOverflow'
          ? 'valid-overflow'
          : 'valid-fit'
  useCircularOverflowScroll(mapSvgRef, {
    enabled: mapLayoutMode === 'arcOverflow',
    documentIdentity: record.id,
  })

  function clientToSvg(clientX: number, clientY: number, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  function manualPoseAt(siteStart: number, svgX: number, svgY: number): ManualLabelPose {
    const connectorEnd = { x: svgX, y: svgY }
    const textAnchor: 'start' | 'end' = connectorEnd.x >= ringDrawCenterX ? 'start' : 'end'
    const angle = circularMapAngle(siteStart, record.sequence.length, record.topology)
    const dist = Math.hypot(connectorEnd.x - ringDrawCenterX, connectorEnd.y - ringDrawCenterY)
    const stub = Math.min(18.6, Math.max(2, dist - renderRadius - 2))
    const elbow = {
      x: ringDrawCenterX + Math.cos(angle) * (renderRadius + stub),
      y: ringDrawCenterY + Math.sin(angle) * (renderRadius + stub),
    }
    return { connectorEnd, elbow, x: connectorEnd.x, textAnchor }
  }

  function positionFromPointer(svg: SVGSVGElement, clientX: number, clientY: number) {
    const { x: svgX, y: svgY } = clientToSvg(clientX, clientY, svg)
    const angle = Math.atan2(svgY - ringDrawCenterY, svgX - ringDrawCenterX)
    return circularMapPositionFromAngle(angle, record.sequence.length, record.topology)
  }

  const rulerSelectBandPath = circularMapRulerSelectBandPath(
    ringDrawCenterX,
    ringDrawCenterY,
    renderRadius,
    rulerBandHalfWidth,
    rulerTickLength,
    record.topology,
  )


  return (
    <svg
      ref={mapSvgRef}
      className={`plasmid-map is-min-locked${manualLabelPlacement ? ' is-manual-label-place' : ''}`}
      width={svgPixelWidth}
      height={svgPixelHeight}
      viewBox={svgViewBox}
      data-router-selection-status={routerSelectionStatus}
      data-map-expected-enzyme-sites={routerDebugEnabled ? JSON.stringify(enzymeCalloutSites.map(siteKey)) : undefined}
      data-map-expected-primer-ids={routerDebugEnabled ? JSON.stringify([...primerCalloutMeta.values()].map((meta) => meta.primerId)) : undefined}
      data-map-expected-feature-ids={routerDebugEnabled ? JSON.stringify([...new Set(mapRenderedFeatures.map((info) => info.feature.id))]) : undefined}
      role="img"
      aria-label={`${record.name} circular plasmid map`}
      onPointerMove={(event) => {
        if (draggingLabelKey) {
          event.preventDefault()
          const svg = event.currentTarget
          const { x, y } = clientToSvg(event.clientX, event.clientY, svg)
          const siteStart = Number(draggingLabelKey.split('::')[1] ?? 0)
          const pose = manualPoseAt(siteStart, x, y)
          setManualLabelPoses((current) => {
            const next = new Map(current)
            next.set(draggingLabelKey, pose)
            return next
          })
        }
      }}
      onPointerUp={(event) => {
        if (draggingLabelKey) {
          setDraggingLabelKey(null)
          try {
            event.currentTarget.releasePointerCapture(event.pointerId)
          } catch {
            // ignore
          }
        }
      }}
      onPointerCancel={() => {
        setDraggingLabelKey(null)
        setDragStart(null)
        setDragEnd(null)
      }}
    >
      {enzymeTooltip.portal}
      <g>
      {record.topology === 'circular' ? (
        <>
          <circle cx={ringDrawCenterX} cy={ringDrawCenterY} r={renderRadius + CIRCULAR_BACKBONE_HALF_WIDTH_PX} className="map-backbone outer" />
          <circle cx={ringDrawCenterX} cy={ringDrawCenterY} r={renderRadius - CIRCULAR_BACKBONE_HALF_WIDTH_PX} className="map-backbone inner" />
        </>
      ) : (
        (() => {
          const startAngle = circularMapStartAngle('linear')
          const sweep = circularMapSweepRadians('linear')
          const endAngle = startAngle + sweep
          const largeArc = sweep > Math.PI ? 1 : 0
          function horseshoeArc(r: number) {
            const sx = ringDrawCenterX + Math.cos(startAngle) * r
            const sy = ringDrawCenterY + Math.sin(startAngle) * r
            const ex = ringDrawCenterX + Math.cos(endAngle) * r
            const ey = ringDrawCenterY + Math.sin(endAngle) * r
            return `M ${sx} ${sy} A ${r} ${r} 0 ${largeArc} 1 ${ex} ${ey}`
          }
          const outerR = renderRadius + 3
          const innerR = renderRadius - 3
          const outerStart = {
            x: ringDrawCenterX + Math.cos(startAngle) * outerR,
            y: ringDrawCenterY + Math.sin(startAngle) * outerR,
          }
          const outerEnd = {
            x: ringDrawCenterX + Math.cos(endAngle) * outerR,
            y: ringDrawCenterY + Math.sin(endAngle) * outerR,
          }
          const innerStart = {
            x: ringDrawCenterX + Math.cos(startAngle) * innerR,
            y: ringDrawCenterY + Math.sin(startAngle) * innerR,
          }
          const innerEnd = {
            x: ringDrawCenterX + Math.cos(endAngle) * innerR,
            y: ringDrawCenterY + Math.sin(endAngle) * innerR,
          }
          return (
            <>
              <path d={horseshoeArc(outerR)} className="map-backbone outer" />
              <path d={horseshoeArc(innerR)} className="map-backbone inner" />
              <line x1={outerStart.x} y1={outerStart.y} x2={innerStart.x} y2={innerStart.y} className="map-backbone" />
              <line x1={outerEnd.x} y1={outerEnd.y} x2={innerEnd.x} y2={innerEnd.y} className="map-backbone" />
            </>
          )
        })()
      )}
      {liveRange && <path d={record.topology === 'circular' && liveRange.start === 0 && liveRange.end === record.sequence.length
        ? `${arcForRange(0, record.sequence.length / 2, selectionOffset)} ${arcForRange(record.sequence.length / 2, record.sequence.length, selectionOffset)}`
        : arcForRange(liveRange.start, liveRange.end, selectionOffset)} className="map-selection" />}
      {liveRange && (
        <g className="clock-selection-markers">
          {(selectionCutStrandPair
            ? [...new Set([
                selectionCutStrandPair.forward.start,
                selectionCutStrandPair.reverse.start,
                selectionCutStrandPair.forward.end,
                selectionCutStrandPair.reverse.end,
              ])]
            : [liveRange.start, liveRange.end]
          ).map((position, index) => clockHand(position, `clock-hand ${index === 0 ? 'start' : index === 1 ? 'end' : 'staggered'}`))}
        </g>
      )}
      {(() => {
        const origin = point(0, originNotchOuterOffset)
        const originInward = point(0, originNotchOuterOffset - originNotchLength)
        return <line x1={origin.x} y1={origin.y} x2={originInward.x} y2={originInward.y} className="map-tick map-tick-origin" />
      })()}
      {rulerMarks.map((position) => {
        const innerEdge = point(position, rulerInnerEdgeOffset)
        const tickEnd = point(position, rulerInnerEdgeOffset - rulerTickLength)
        return <line key={position} x1={innerEdge.x} y1={innerEdge.y} x2={tickEnd.x} y2={tickEnd.y} className="map-tick" />
      })}
      <path
        className="map-select-target"
        d={rulerSelectBandPath}
        fillRule="evenodd"
        aria-label="Drag on the ruler to select sequence positions"
        onPointerDown={(event) => {
          if (manualLabelPlacement || draggingLabelKey) return
          const svg = event.currentTarget.ownerSVGElement
          if (!svg) return
          event.preventDefault()
          event.stopPropagation()
          const position = positionFromPointer(svg, event.clientX, event.clientY)
          if ((event.shiftKey || event.ctrlKey || event.metaKey) && onExtendToBase) {
            // Circular map returns nearest base index; extend to the seam after that base.
            onExtendToBase(Math.min(record.sequence.length, position + 1))
            return
          }
          setDragStart(position)
          setDragEnd(position)
          onRangeSelect({ start: position, end: Math.min(record.sequence.length, position + 1) })
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (dragStart === null) return
          const svg = event.currentTarget.ownerSVGElement
          if (!svg) return
          event.preventDefault()
          const position = positionFromPointer(svg, event.clientX, event.clientY)
          setDragEnd(position)
          selectFromDrag(dragStart, position)
        }}
        onPointerUp={(event) => {
          const svg = event.currentTarget.ownerSVGElement
          if (!svg) return
          event.preventDefault()
          const start = dragStart
          const end = positionFromPointer(svg, event.clientX, event.clientY)
          setDragStart(null)
          setDragEnd(null)
          if (start === null) return
          selectFromDrag(start, end)
          try {
            event.currentTarget.releasePointerCapture(event.pointerId)
          } catch {
            // ignore
          }
        }}
        onPointerCancel={() => {
          setDragStart(null)
          setDragEnd(null)
        }}
      />
      {mapRenderedFeatures.map((info, index) => {
        const isSelected = selectedFeatureIds.includes(info.feature.id) || info.feature.id === selectedFeatureId
        const isOrf = isOrfFeature(info.feature)
        const labelPathId = `${svgIdScope}-feature-label-${index}`
        const calloutPathId = `${svgIdScope}-feature-callout-label-${index}`
        const innerLabel = featureCallouts.get(info.segmentId)
        const bodyLevelOverride = baseLayouts.featureBodyLevels.get(info.segmentId)
        const uncappedRenderLevel =
          bodyLevelOverride != null
            ? bodyLevelOverride
            : innerLabel?.kind === 'outer'
              ? innerLabel.renderLevel
              : info.level
        // Outer-label body packing can push a feature inward; never crush onto a deeper row.
        if (featureLevelBand(uncappedRenderLevel) > effectiveFeatureLevelLimit) return null
        const renderInfo =
          uncappedRenderLevel === info.level ? info : { ...info, level: uncappedRenderLevel }
        const useArcLabel = !(conceptRoute && innerLabel?.kind === 'outer') && featureLabelFits(renderInfo)
        const renderArrow = featureDrawableArrow(renderInfo)
        const labelColor = contrastTextColor(info.feature.color)
        const orfGlow = orfGlowColor(info.feature)
        const orfCore = orfCoreColor(info.feature)
        return (
          <g
            key={info.segmentId}
            data-map-feature-id={info.feature.id}
            data-map-feature-segment={info.segmentId}
            className={`${isSelected ? 'selected-map-feature' : ''}${isSelected && selectedFeatureIds.length >= 3 ? ' is-multi-feature-selection' : ''}`}
            onClick={(event) => {
              event.stopPropagation()
              onSelect(info.feature.id, event.shiftKey || event.ctrlKey || event.metaKey, info.start)
            }}
            onDoubleClick={(event) => {
              event.stopPropagation()
              if (!isOrf) onFeatureEdit(info.feature.id)
            }}
            onContextMenu={isOrf && onFeatureOpenAsProtein ? (event) => {
              event.preventDefault()
              event.stopPropagation()
              onSelect(info.feature.id, false, info.start)
              onFeatureOpenAsProtein(info.feature.id)
            } : undefined}
            onPointerDown={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
          >
            {isOrf ? (
              <>
                {isSelected && selectedFeatureIds.length < 3 && <path d={featureBodyArc(renderInfo, renderArrow)} className="map-feature-orf-halo" />}
                <path d={featureBodyArc(renderInfo, renderArrow)} stroke={orfGlow} className={`map-feature-orf-glow ${renderArrow === 'reverse' ? 'reverse' : ''}`} />
                <path d={featureBodyArc(renderInfo, renderArrow)} stroke={orfCore} className={`map-feature-orf-core ${renderArrow === 'reverse' ? 'reverse' : ''}`} />
                {(renderArrow === 'forward' || renderArrow === 'both') && <polygon points={featureArrow(renderInfo, 4, 0, 2, 'forward')} fill={orfCore} className="map-feature-orf-arrow" />}
                {(renderArrow === 'reverse' || renderArrow === 'both') && <polygon points={featureArrow(renderInfo, 4, 0, 2, 'reverse')} fill={orfCore} className="map-feature-orf-arrow" />}
                {(renderArrow === 'forward' || renderArrow === 'both') && <path d={featureArrowOutline(renderInfo, 4, 0, 2, 'forward')} className="map-feature-orf-arrow-outline" />}
                {(renderArrow === 'reverse' || renderArrow === 'both') && <path d={featureArrowOutline(renderInfo, 4, 0, 2, 'reverse')} className="map-feature-orf-arrow-outline" />}
              </>
            ) : (
              <>
                {isSelected && selectedFeatureIds.length < 3 && !isFeatureNoColor(renderInfo.feature.color) && <path d={featureBandPath(renderInfo, 11.75, renderArrow)} className="selected-feature-halo" />}
                {isFeatureNoColor(renderInfo.feature.color) ? (
                  (() => {
                    const halfWidth = 7.75
                    const trackRadius = featureRadius(renderInfo.level)
                    const startOuter = point(renderInfo.start, halfWidth, trackRadius)
                    const startInner = point(renderInfo.start, -halfWidth, trackRadius)
                    const endOuter = point(renderInfo.end, halfWidth, trackRadius)
                    const endInner = point(renderInfo.end, -halfWidth, trackRadius)
                    const stripeThickness = featureNoColorStripeThickness(halfWidth * 2)
                    return (
                      <g className={`feature-nocolor${isSelected ? ' is-selected' : ''}`}>
                        <path
                          d={featureBandPath(renderInfo, halfWidth, renderArrow)}
                          className="feature-nocolor-hit"
                        />
                        <line
                          x1={startOuter.x}
                          y1={startOuter.y}
                          x2={startInner.x}
                          y2={startInner.y}
                          className="feature-nocolor-cap"
                        />
                        <line
                          x1={endOuter.x}
                          y1={endOuter.y}
                          x2={endInner.x}
                          y2={endInner.y}
                          className="feature-nocolor-cap"
                        />
                        <path
                          d={arcForRange(renderInfo.start, renderInfo.end, 0, trackRadius)}
                          className="feature-nocolor-stripe-arc"
                          style={{ strokeWidth: stripeThickness }}
                        />
                      </g>
                    )
                  })()
                ) : (
                  <path
                    d={featureBandPath(renderInfo, 7.75, renderArrow)}
                    style={{ fill: renderInfo.feature.color }}
                    className="map-feature-shape"
                  />
                )}
                {cleavageArrowsOnSegment(renderInfo.feature, renderInfo.start, renderInfo.end).map((cleavagePos) => {
                  const trackRadius = featureRadius(renderInfo.level)
                  // Draw on the base boundary (same as caret), not the base center.
                  const center = point(cleavagePos, 0, trackRadius)
                  const angleDeg =
                    (circularMapAngle(cleavagePos, record.sequence.length, record.topology) * 180) / Math.PI
                  return (
                    <CleavageArrowMark
                      key={`${renderInfo.segmentId}-cleavage-${cleavagePos}`}
                      transform={`translate(${center.x} ${center.y}) rotate(${angleDeg + 90})`}
                      title={`Cleavage site ${cleavagePos + 1}`}
                    />
                  )
                })}
              </>
            )}
            {displaySettings.features.labelsVisible && !isOrf && useArcLabel && baseLayouts.preferredLabelSegmentIds.has(info.segmentId) ? (
              <>
                {isFeatureNoColor(info.feature.color) && (
                  <path
                    d={featureNoColorLabelBackdropArc(
                      renderInfo,
                      featureRadius(renderInfo.level),
                      estimateLinearInlineFeatureTextWidthPx(featureDisplayName(info.feature), featureInlineFontSizePx) + 6,
                      { x: drawCenterX, y: drawCenterY },
                    )}
                    className="feature-nocolor-label-backdrop-arc"
                    style={{ strokeWidth: featureInlineFontSizePx + 2 }}
                  />
                )}
                <path id={labelPathId} d={featureLabelArc(renderInfo)} className="feature-label-path" />
                <text
                  className={`map-label map-label-arc map-label-in-body${isFeatureNoColor(info.feature.color) ? ' map-label-nocolor' : ''}`}
                  dominantBaseline="central"
                  style={{ fill: labelColor, fontSize: featureInlineFontSizePx, fontWeight: featureInlineFontWeight }}
                >
                  <textPath
                    className={isFeatureNoColor(info.feature.color) ? 'map-label-nocolor' : undefined}
                    href={`#${labelPathId}`}
                    startOffset="50%"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={labelColor}
                  >
                    {featureDisplayName(info.feature)}
                  </textPath>
                </text>
              </>
            ) : !isOrf && innerLabel?.kind === 'inner' && baseLayouts.preferredLabelSegmentIds.has(info.segmentId) ? (
              <g className="feature-callout">
                {innerLabel.withLine && <line x1={innerLabel.anchor.x} y1={innerLabel.anchor.y} x2={innerLabel.leaderEnd.x} y2={innerLabel.leaderEnd.y} />}
                {isFeatureNoColor(info.feature.color) && (
                  <path
                    d={innerLabel.labelPath}
                    className="feature-nocolor-label-backdrop-arc"
                    vectorEffect="non-scaling-stroke"
                    style={{ strokeWidth: featureInlineFontSizePx + 2 }}
                  />
                )}
                <path id={calloutPathId} d={innerLabel.labelPath} className="feature-label-path" />
                <text
                  className="map-label map-label-arc map-label-inner-lumen"
                  dominantBaseline="central"
                  style={{ fill: 'var(--vg-map-ink)', fontSize: featureInlineFontSizePx, fontWeight: featureInlineFontWeight }}
                >
                  <textPath
                    href={`#${calloutPathId}`}
                    startOffset="50%"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--vg-scientific-label-ink)"
                  >
                    {featureDisplayName(info.feature)}
                  </textPath>
                </text>
              </g>
            ) : !isOrf && allowOuterFeatureLabels && innerLabel?.kind === 'outer' && baseLayouts.preferredLabelSegmentIds.has(info.segmentId) ? (
              <g className="feature-callout feature-callout-external">
                {(() => {
                  const box = innerLabel.callout.box
                  const { anchor, elbow } = innerLabel.callout
                  const paint = featureCalloutPaintJoin(box, elbow, outsideLabelFontSizePx + 2, innerLabel.callout.labelCurveNearInset ?? 0)
                  const bodyRadius = featureRadius(renderInfo.level) + CIRCULAR_FEATURE_HALF_WIDTH_PX + 1.2
                  const bodyJoin = featureCalloutBodyJoin({ x: drawCenterX, y: drawCenterY }, anchor, elbow, bodyRadius)
                  const leaderPoints = conceptLeaderPoints(bodyJoin, elbow, { ...box, top: paint.top, bottom: paint.bottom },
                        innerLabel.callout.textAnchor === 'start' ? 'right' : 'left')
                  return (
                    <>
                    <polyline points={leaderPoints} />
                    <rect
                      x={box.left}
                      y={paint.top}
                      width={box.right - box.left}
                      height={paint.bottom - paint.top}
                      rx={paint.radius}
                      ry={paint.radius}
                    />
                    </>
                  )
                })()}
                <text
                  x={(innerLabel.callout.box.left + innerLabel.callout.box.right) / 2 +
                    (innerLabel.callout.textAnchor === 'start'
                      ? (CIRCULAR_FEATURE_NEAR_BADGE_PADDING_PX - CIRCULAR_FEATURE_BADGE_PADDING_PX) / 2
                      : innerLabel.callout.textAnchor === 'end'
                        ? (CIRCULAR_FEATURE_BADGE_PADDING_PX - CIRCULAR_FEATURE_NEAR_BADGE_PADDING_PX) / 2
                        : 0)}
                  y={(innerLabel.callout.box.top + innerLabel.callout.box.bottom) / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  style={{ fontSize: outsideLabelFontSizePx + 2, fontWeight: 750 }}
                >
                  {featureDisplayName(info.feature)}
                </text>
              </g>
            ) : null}
          </g>
        )
      })}
      {mapFeatureGapLinks.map((gap, index) => {
        const key = `${gap.featureId}:${gap.start}-${gap.end}`
        const labelFeature = baseLayouts.gapLabelConnectors.get(gap.featureId)
        const carriesLabel = labelFeature?.start === gap.start && labelFeature.end === gap.end && labelFeature.level === gap.level
        const feature = labelFeature ? mapRenderedFeatures.find((info) => info.feature.id === gap.featureId)?.feature : null
        const pathId = `${svgIdScope}-feature-gap-label-${index}`
        const path = arcForRange(gap.start, gap.end, 0, featureRadius(gap.level))
        return (
          <g key={key} className={selectedFeatureIds.length >= 3 && selectedFeatureIds.includes(gap.featureId) ? 'is-multi-feature-selection' : undefined}>
            <path d={path} className="map-feature-gap-connector" />
            {carriesLabel && feature && (
              <>
                <path
                  d={path}
                  className="feature-gap-label-backdrop"
                  style={{ strokeWidth: featureInlineFontSizePx + 4 }}
                />
                <path id={pathId} d={path} className="feature-label-path" />
                <text
                  className={`map-label map-label-arc map-feature-gap-label${isFeatureNoColor(feature.color) ? ' map-label-nocolor' : ''}`}
                  dominantBaseline="central"
                  style={{ fill: contrastTextColor(feature.color), fontSize: featureInlineFontSizePx, fontWeight: featureInlineFontWeight }}
                >
                  <textPath
                    className={isFeatureNoColor(feature.color) ? 'map-label-nocolor' : undefined}
                    href={`#${pathId}`}
                    startOffset="50%"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={contrastTextColor(feature.color)}
                  >
                    {featureDisplayName(feature)}
                  </textPath>
                </text>
              </>
            )}
          </g>
        )
      })}

      {[...primerCalloutMeta.entries()].map(([key, meta]) => {
        const primerRingRadius = meta.strand === 'forward' ? renderRadius + PRIMER_RULER_OFFSET_PX : renderRadius - PRIMER_RULER_OFFSET_PX
        const selected = primerIsSelectedOnMap(meta.primerId, selectedPrimerId, selectedPrimerIds)
        const accent = primerMapAccentColor(meta.color, selected)
        return (
          <path
            key={`primer-annealed-${key}`}
            d={arcForRange(meta.start, meta.end, 0, primerRingRadius)}
            className={`primer-callout-annealed${selected ? ' is-selected' : ''}${!selected && contrastTextColor(meta.color) === '#fff' ? ' primer-dark-color-leader' : ''}`}
            style={{
              stroke: accent,
              '--primer-dark-contrast-color': darkThemePrimerColor(meta.color),
            } as CSSProperties}
          />
        )
      })}

      {sgRnaMapDisplaySegments(
        sgRnaMapSegments,
        (renderRadius * circularMapSweepRadians(record.topology)) / Math.max(1, record.sequence.length),
        record.topology === 'linear' ? { minPosition: 0, maxPosition: record.sequence.length } : undefined,
      ).map((segment, index) => {
        const guideId = segment.annotation.guide.id
        const selected = selectedFeatureId === guideId || selectedFeatureIds.includes(guideId)
        const ringRadius = sgRnaCircularBindingRadius(renderRadius, segment.strand)
        const arrow = segment.part === 'pam'
          ? sgRnaMapPamArrowSpan(segment, (ringRadius * circularMapSweepRadians(record.topology)) / Math.max(1, record.sequence.length))
          : null
        const arrowPoints = arrow
          ? [
              point(arrow.tipBp, 0, ringRadius),
              point(arrow.baseBp, SG_RNA_MAP_PAM_ARROW_HALF_WIDTH_PX, ringRadius),
              point(arrow.baseBp, -SG_RNA_MAP_PAM_ARROW_HALF_WIDTH_PX, ringRadius),
            ].map(({ x, y }) => `${x},${y}`).join(' ')
          : null
        return <g
          key={`sgrna-map-${segment.annotation.id}-${segment.part}-${index}`}
          data-map-guide-id={guideId}
          className={`sgrna-map-callout${selected ? ' is-selected' : ''}${selected && selectedFeatureIds.length >= 3 ? ' is-multi-feature-selection' : ''}`}
          onClick={(event) => { event.stopPropagation(); onSelect(guideId, event.shiftKey || event.ctrlKey || event.metaKey) }}
          onDoubleClick={(event) => { event.stopPropagation(); onFeatureEdit(guideId) }}
        >
          {arrowPoints
            ? <polygon points={arrowPoints} className="sgrna-map-pam-arrow" />
            : <path d={arcForRange(segment.start, segment.end, 0, ringRadius)} className="sgrna-map-binding" />}
          <title>{`${segment.annotation.guide.name} ${segment.part === 'pam' ? `PAM ${segment.annotation.observedPam}` : 'guide'} · ${segment.annotation.nuclease}`}</title>
        </g>
      })}

      {enzymeCallouts.map((callout) => {
        const { site, index, anchor, label } = callout
        const poseKey = `${site.enzyme.name}::${site.start}::${index}`
        const override = manualLabelPoses.get(poseKey)
        const elbow = override?.elbow ?? callout.elbow
        const connectorEnd = override?.connectorEnd ?? callout.connectorEnd
        const leaderPoints = (leaderAnchor: Point) => !override
          ? conceptLeaderPoints(leaderAnchor, elbow, callout.box, callout.textAnchor === 'start' ? 'right' : 'left')
          : `${leaderAnchor.x},${leaderAnchor.y} ${elbow.x},${elbow.y} ${connectorEnd.x},${connectorEnd.y}`
        const leaderDx = connectorEnd.x - elbow.x
        const leaderDy = connectorEnd.y - elbow.y
        const renderedLabelY = override || !callout.labelCurveCenter
          ? connectorEnd.y
          : (callout.box.top + callout.box.bottom) / 2
            - (callout.labelInkCenterOffsetPx ?? 0)
        const x = override?.x ?? callout.x
        const textAnchor = override?.textAnchor ?? callout.textAnchor
        const primerMeta = primerCalloutMeta.get(siteKey(site))
        const sgRnaMeta = sgRnaCalloutMeta.get(siteKey(site))
        const nativeSmoothRoute = Boolean(callout.labelCurveCenter && !override)
        const smoothSelectedBadge = nativeSmoothRoute
        const facingInset = circularLeaderFacingTextInset(
          callout.labelCurveNearInset ?? 0,
          leaderDx,
          leaderDy,
        )
        const renderedLabelX = nativeSmoothRoute
          ? textAnchor === 'start'
            ? callout.box.left + facingInset
            : textAnchor === 'end'
              ? callout.box.right - facingInset
              : (callout.box.left + callout.box.right) / 2
          : mapCalloutTextOriginX(
              x,
              textAnchor,
              primerMeta || !sgRnaMeta ? outsideLabelLeaderGapPx : 0,
            )
        const selectedBadgeNearPadding = CIRCULAR_SELECTED_BADGE_PADDING_PX / CIRCULAR_LEADER_PADDING_REDUCTION
        const maxPoleAdvance = (callout.labelCurveNearInset ?? 0) + CIRCULAR_POLE_GLYPH_CONTACT_ALLOWANCE_PX
        const actualPoleAdvance = textAnchor === 'start'
          ? connectorEnd.x - callout.box.left
          : textAnchor === 'end'
            ? callout.box.right - connectorEnd.x
            : 0
        const selectedBadgeProgress = maxPoleAdvance > 0
          ? Math.max(0, Math.min(1, actualPoleAdvance / maxPoleAdvance))
          : 0
        const selectedBadgeEdgeGap = selectedBadgeNearPadding - selectedBadgeProgress * (selectedBadgeNearPadding + CIRCULAR_POLE_GLYPH_CONTACT_ALLOWANCE_PX)
        const selectedBadgeTextX = smoothSelectedBadge
          ? connectorEnd.x + (textAnchor === 'start' ? 1 : textAnchor === 'end' ? -1 : 0) * selectedBadgeEdgeGap
          : renderedLabelX
        const selectedBadgeLeaderY = smoothSelectedBadge ? connectorEnd.y : undefined
        const compactSelectedFootprint = smoothSelectedBadge && (
          primerMeta || (!sgRnaMeta && site.match !== '__feature_callout__')
        )
          ? callout.box
          : undefined
        const selectedLabelX = compactSelectedFootprint ? renderedLabelX : selectedBadgeTextX

        function beginManualDrag(event: ReactPointerEvent<SVGGElement>) {
          if (!manualLabelPlacement) return false
          event.stopPropagation()
          event.preventDefault()
          const svg = event.currentTarget.ownerSVGElement
          if (!svg) return true
          svg.setPointerCapture(event.pointerId)
          setDraggingLabelKey(poseKey)
          const { x: svgX, y: svgY } = clientToSvg(event.clientX, event.clientY, svg)
          const pose = manualPoseAt(site.start, svgX, svgY)
          setManualLabelPoses((current) => {
            const next = new Map(current)
            next.set(poseKey, pose)
            return next
          })
          return true
        }

        if (sgRnaMeta) {
          const guideId = sgRnaMeta.guide.id
          const selected = selectedFeatureId === guideId || selectedFeatureIds.includes(guideId)
          const anchor = sgRnaCircularLeaderAnchor(
            sgRnaMeta,
            record.sequence.length,
            ringDrawCenterX,
            ringDrawCenterY,
            renderRadius,
            record.topology,
          )
          return <g
            key={poseKey}
            data-map-guide-id={guideId}
            className={`enzyme-callout sgrna-map-callout${selected ? ' is-selected' : ''}${selected && selectedFeatureIds.length >= 3 ? ' is-multi-feature-selection' : ''}`}
            onClick={(event) => { event.stopPropagation(); onSelect(guideId, event.shiftKey || event.ctrlKey || event.metaKey) }}
            onDoubleClick={(event) => { event.stopPropagation(); onFeatureEdit(guideId) }}
          >
            <polyline points={leaderPoints(anchor)} className="sgrna-map-leader" />
            {selected
              ? <SelectedMapCalloutLabel
                  label={label}
                  x={smoothSelectedBadge ? selectedBadgeTextX : x}
                  y={renderedLabelY}
                  textAnchor={textAnchor}
                  fontSize={SG_RNA_MAP_LABEL_FONT_SIZE_PX}
                  fontWeight={SG_RNA_MAP_LABEL_FONT_WEIGHT}
                  leaderFacingPadding={smoothSelectedBadge ? selectedBadgeNearPadding : undefined}
                  leaderConnectorY={selectedBadgeLeaderY}
                  textClassName="sgrna-map-name"
                />
              : <text x={renderedLabelX} y={renderedLabelY} textAnchor={textAnchor} dominantBaseline="middle" className="sgrna-map-name">{label}</text>}
          </g>
        }
        if (primerMeta) {
          // Thin annealed line beside the ruler: top/forward outside, bottom/reverse inside.
        const primerRingRadius = primerMeta.strand === 'forward' ? renderRadius + PRIMER_RULER_OFFSET_PX : renderRadius - PRIMER_RULER_OFFSET_PX
          const primerAnchor = point(primerMeta.anneal5Prime, 0, primerRingRadius)
          const selected = primerIsSelectedOnMap(primerMeta.primerId, selectedPrimerId, selectedPrimerIds)
          const accent = primerMapAccentColor(primerMeta.color, selected)
          const primerStroke = { stroke: accent }
          return (
            <g
              key={poseKey}
              data-map-primer-id={primerMeta.primerId}
              className={`enzyme-callout primer-callout${selected ? ' is-selected' : ''}${manualLabelPlacement ? ' is-draggable' : ''}`}
              onClick={(event) => {
                event.stopPropagation()
                if (!manualLabelPlacement) onPrimerSelect(primerMeta.primerId, event.shiftKey || event.ctrlKey || event.metaKey)
              }}
              onDoubleClick={(event) => {
                if (manualLabelPlacement || !onPrimerEdit) return
                event.stopPropagation()
                event.preventDefault()
                onPrimerEdit(primerMeta.primerId)
              }}
              onPointerDown={(event) => {
                if (beginManualDrag(event)) return
                event.stopPropagation()
              }}
              onPointerUp={(event) => event.stopPropagation()}
            >
              <polyline
                points={leaderPoints(primerAnchor)}
                className={!selected && contrastTextColor(primerMeta.color) === '#fff' ? 'primer-dark-color-leader' : undefined}
                style={{
                  ...primerStroke,
                  '--primer-dark-contrast-color': darkThemePrimerColor(primerMeta.color),
                } as CSSProperties}
              />
              {selected ? (
                <SelectedPrimerMapLabel
                  label={label}
                  x={selectedLabelX}
                  y={renderedLabelY}
                  textAnchor={textAnchor}
                  fontSize={outsideLabelFontSizePx}
                  fontWeight={primerFontWeight}
                  leaderFacingPadding={smoothSelectedBadge ? selectedBadgeNearPadding : undefined}
                  leaderConnectorY={selectedBadgeLeaderY}
                  leaderConnectorX={compactSelectedFootprint ? connectorEnd.x : undefined}
                  backgroundBox={compactSelectedFootprint
                    ? selectedCalloutHighlightBox(callout, enzymeCallouts, featureCallouts, 0, canvas.height)
                    : undefined}
                />
              ) : (
                <text
                  x={renderedLabelX}
                  y={renderedLabelY}
                  textAnchor={textAnchor}
                  dominantBaseline="alphabetic"
                  dy="0.35em"
                  className={contrastTextColor(primerMeta.color) === '#fff' ? 'primer-label-needs-light-ink' : undefined}
                  style={{
                    fontSize: outsideLabelFontSizePx,
                    fontWeight: primerFontWeight,
                    fill: primerMeta.color,
                    '--primer-dark-contrast-color': darkThemePrimerColor(primerMeta.color),
                  } as CSSProperties}
                >
                  <MapCalloutLabelContent label={label} kind="primer" anchor={textAnchor} />
                </text>
              )}
            </g>
          )
        }
        const labelStyle = enzymeLabelDisplayStyle(site, enzymePreferences, enzymeCounts)
        const isUnique =
          enzymePreferences.boldUniqueCutters && uniqueEnzymeCalloutKeys.has(siteKey(site))
        const selected = restrictionSiteIsSelected(site, selectedRestrictionSites)
        const weight = labelStyle.bold ? uniqueEnzymeFontWeight : enzymeFontWeight
        const displayedLabel = mapCalloutLabelParts(label, 'enzyme', textAnchor).text
        const hovered = enzymeCalloutMatchesHover(displayedLabel, hoveredEnzymeName)
        return (
          <g
            key={poseKey}
            data-map-enzyme-site={siteKey(site)}
            className={`enzyme-callout${isUnique ? ' is-unique' : ''}${selected ? ' is-selected' : ''}${manualLabelPlacement ? ' is-draggable' : ''}${hovered ? ' is-enzyme-hovered' : ''}`}
            onPointerEnter={(event) => setHoveredEnzymeName(restrictionSiteFromCalloutClick(event, displayedLabel, site, restrictionSites).enzyme.name)}
            onPointerMove={(event) => setHoveredEnzymeName(restrictionSiteFromCalloutClick(event, displayedLabel, site, restrictionSites).enzyme.name)}
            onPointerLeave={() => setHoveredEnzymeName(null)}
            onClick={(event) => {
              event.stopPropagation()
              if (!manualLabelPlacement) {
                onRestrictionSelect(
                  restrictionSiteFromCalloutClick(event, displayedLabel, site, restrictionSites),
                  event.shiftKey || event.ctrlKey || event.metaKey,
                )
              }
            }}
            onDoubleClick={(event) => {
              if (manualLabelPlacement) return
              openEnzymeInfoFromCalloutGroup(event, displayedLabel, site.enzyme.name, onEnzymeInfo)
            }}
            onPointerDown={(event) => {
              if (beginManualDrag(event)) return
              event.stopPropagation()
            }}
            onPointerUp={(event) => event.stopPropagation()}
          >
            <polyline points={leaderPoints(anchor)} />
            <g onPointerMove={(event) => {
              const hoveredSite = restrictionSiteFromCalloutClick(event, displayedLabel, site, restrictionSites)
              const svgRect = event.currentTarget.ownerSVGElement?.getBoundingClientRect()
              const mapCenterX = svgRect ? svgRect.left + svgRect.width / 2 : window.innerWidth / 2
              const horizontalSide = event.clientX < mapCenterX ? 'left' : 'right'
              enzymeTooltip.hover(hoveredSite, enzymeCounts[hoveredSite.enzyme.name] ?? 0, event.clientX, event.clientY, 'pointer', false, undefined, horizontalSide)
            }} onPointerLeave={enzymeTooltip.dismiss} onPointerDown={enzymeTooltip.dismiss}>
            {selected ? (
              <SelectedMapCalloutLabel
                label={label}
                mapCalloutKind="enzyme"
                x={selectedLabelX}
                y={renderedLabelY}
                textAnchor={textAnchor}
                fontSize={outsideLabelFontSizePx}
                fontWeight={weight}
                textClassName={enzymeLabelTextClassName(labelStyle)}
                leaderFacingPadding={smoothSelectedBadge ? selectedBadgeNearPadding : undefined}
                leaderConnectorY={selectedBadgeLeaderY}
                leaderConnectorX={compactSelectedFootprint ? connectorEnd.x : undefined}
                trimFarEdgeToGlyph={Boolean(compactSelectedFootprint)}
                backgroundBox={compactSelectedFootprint
                  ? selectedCalloutHighlightBox(callout, enzymeCallouts, featureCallouts, 0, canvas.height)
                  : undefined}
              />
            ) : (
              <EnzymeCalloutLabelText
                label={label}
                mapCalloutKind="enzyme"
                x={renderedLabelX}
                y={renderedLabelY}
                textAnchor={textAnchor}
                labelStyle={labelStyle}
                fontSize={outsideLabelFontSizePx}
                fontWeight={weight}
                onEnzymeInfo={onEnzymeInfo}
              />
            )}
            </g>
          </g>
        )
      })}

      {/* Product Vector/Insert bands sit above enzyme leaders so leaders tuck under the temp features. */}
      {featureDrawableSegments(rulerTrackFeatures, record.sequence.length).map((segment, index) => {
        const label = segment.feature.name.trim()
        const span =
          segment.end >= segment.start
            ? segment.end - segment.start
            : record.sequence.length - segment.start + segment.end
        const mid = segment.start + span / 2
        const midNorm =
          record.topology === 'circular'
            ? ((mid % record.sequence.length) + record.sequence.length) % record.sequence.length
            : Math.min(record.sequence.length, Math.max(0, mid))
        const shouldReverseText =
          record.topology === 'circular' &&
          midNorm > record.sequence.length * 0.25 &&
          midNorm < record.sequence.length * 0.75
        const labelPathId = `${svgIdScope}-ruler-seg-label-${index}`
        const labelPath = shouldReverseText
          ? arcForRangeDirected(segment.end, segment.start, 0, renderRadius, 0, span)
          : arcForRangeDirected(segment.start, segment.end, 0, renderRadius, 1, span)
        const arcLengthPx =
          (span / Math.max(1, record.sequence.length)) * circularMapSweepRadians(record.topology) * renderRadius
        const showLabel = label.length > 0 && arcLengthPx >= label.length * 6.2 + 10
        return (
          <g key={`ruler-${segment.segmentId}`} className="map-ruler-segment-group" pointerEvents="none">
            <path
              d={arcForRange(segment.start, segment.end, 0, renderRadius)}
              className="map-ruler-segment"
              style={{ stroke: segment.feature.color }}
            />
            {showLabel ? (
              <>
                <path id={labelPathId} d={labelPath} className="feature-label-path" />
                <text
                  className="map-ruler-segment-label map-label-arc"
                  style={{ fill: contrastTextColor(segment.feature.color) }}
                >
                  <textPath
                    href={`#${labelPathId}`}
                    startOffset="50%"
                    textAnchor="middle"
                    fill={contrastTextColor(segment.feature.color)}
                  >
                    {label}
                  </textPath>
                </text>
              </>
            ) : null}
          </g>
        )
      })}

      {routerDebugEnabled && (
        <g className="router-debug-overlay" pointerEvents="none" data-layout-mode={mapLayoutMode}>
          {enzymeCallouts.map((callout) => (
            <rect
              key={`router-debug-enzyme-${callout.index}-${callout.site.start}`}
              x={callout.box.left}
              y={callout.box.top}
              width={callout.box.right - callout.box.left}
              height={callout.box.bottom - callout.box.top}
              fill="none"
              stroke="var(--vg-success-border)"
              strokeOpacity="0.55"
              strokeWidth="0.8"
            />
          ))}
          {[...featureCallouts.values()]
            .filter(
              (
                layout,
              ): layout is {
                kind: 'outer'
                callout: EnzymeCallout
                renderLevel: number
              } => layout.kind === 'outer',
            )
            .map((layout, index) => (
              <rect
                key={`router-debug-feature-${index}`}
                x={layout.callout.box.left}
                y={layout.callout.box.top}
                width={layout.callout.box.right - layout.callout.box.left}
                height={layout.callout.box.bottom - layout.callout.box.top}
                fill="none"
                stroke="var(--vg-focus)"
                strokeOpacity="0.45"
                strokeWidth="0.8"
              />
            ))}
        </g>
      )}

      <g className="map-ruler-labels" pointerEvents="none">
        {rulerMarks.map((position) => {
          const label = `${position.toLocaleString()} bp`
          const labelWidth = measureTextWidthPx(
            label,
            `650 ${CIRCULAR_RULER_LABEL_FONT_PX}px system-ui, -apple-system, "Segoe UI", sans-serif`,
            5.4,
          )
          const arc = circularRulerLabelArc(
            position,
            record.sequence.length,
            rulerLabelRadius,
            labelWidth,
            record.topology,
          )
          const labelPathId = `${svgIdScope}-ruler-label-${position}`
          return (
            <g key={position}>
              <path
                id={labelPathId}
                d={arcForRangeDirected(arc.start, arc.end, 0, rulerLabelRadius, arc.sweepFlag, arc.span)}
                className="feature-label-path"
              />
              <text className="map-ruler-label map-label-arc map-label-off-body" dominantBaseline="central">
                <textPath
                  href={`#${labelPathId}`}
                  startOffset="0%"
                  textAnchor="start"
                  dominantBaseline="central"
                >
                  {label}
                </textPath>
              </text>
            </g>
          )
        })}
      </g>

      {(() => {
        const titleX = titleInsideCircle ? ringDrawCenterX : renderCanvasCenterX
        const titleY = titleInsideCircle ? ringDrawCenterY - 6 : canvas.contentBottom + 20
        const subtitleY = titleInsideCircle ? ringDrawCenterY + 16 : canvas.contentBottom + 40
        const editorWidth = Math.max(160, titleTextWidthEstimate + 40)
        return (
          <>
            {editingTitle ? (
              <foreignObject
                x={titleX - editorWidth / 2}
                y={titleY - 20}
                width={editorWidth}
                height={30}
              >
                <input
                  className="map-title-input"
                  autoFocus
                  value={titleDraft}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={commitTitleEdit}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      commitTitleEdit()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      cancelTitleEdit()
                    }
                    event.stopPropagation()
                  }}
                />
              </foreignObject>
            ) : (
              <text
                x={titleX}
                y={titleY}
                textAnchor="middle"
                className={`map-title${onRenameRecord || onEditMapLabel ? ' is-editable' : ''}`}
                onPointerDown={onRenameRecord || onEditMapLabel ? (event) => event.stopPropagation() : undefined}
                onPointerUp={onRenameRecord || onEditMapLabel ? (event) => event.stopPropagation() : undefined}
                onDoubleClick={onRenameRecord || onEditMapLabel ? beginTitleEdit : undefined}
              >
                {onRenameRecord || onEditMapLabel ? <title>Double-click to edit</title> : null}
                {displayedMapLabel}
              </text>
            )}
            <text x={titleX} y={subtitleY} textAnchor="middle" className="map-subtitle">
              {mapSubtitle}
            </text>
          </>
        )
      })()}
      </g>
    </svg>
  )
}
