import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { stableCircularScrollportHeight } from '../../domain/circularMapResponsive'
import { clampCircularVerticalLabelGapPx } from '../../domain/mapLayout'
import type { EnzymePreferences } from '../../domain/enzymePreferences'
import type { CircularConceptRoutingSettings } from '../../domain/circularConceptRouter'
import { ConceptRouterControlsPanel, ConceptRouterDashboard } from './ConceptRouterDashboard'
import { parseCircularMapDebugOptions, resolveConceptRouterSettings } from './circularMapDebugOptions'
import type { ConceptRouterMetricsReport } from './useConceptRouterMetricsReporter'
import type { PrimerBinding, RestrictionSite, SequenceFeature, SequenceRecord } from '../../domain/types'
import type { StrandPairSelection } from '../../domain/sequence'
import type { RestrictionSiteList, SelectionRange } from './mapPrimitives'
import type { CircularMapDisplaySettings } from './PlasmidMap'
import { PlasmidMap } from './PlasmidMap'

type StageSize = { width: number; height: number; mapSize: number; minLocked: boolean }
import type { MapLayoutMode } from './circularMapLayoutHelpers'
const MIN_ROUTING_MAP_SIZE = 324
let lastCircularStageSize: StageSize | null = null

export function CircularMapStage<T extends CircularMapDisplaySettings>({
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
  onDisplaySettingsChange,
  onSaveVisualSettings,
  onRevertVisualSettings,
  onRenameRecord,
  onEditMapLabel,
}: {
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
  onDisplaySettingsChange?: (updater: (current: T) => T) => void
  onSaveVisualSettings?: () => void
  onRevertVisualSettings?: () => void
  onRenameRecord?: (name: string) => void
  onEditMapLabel?: (label: string) => void
}) {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [stageSize, setStageSize] = useState<StageSize>(() => lastCircularStageSize ?? { width: 520, height: 520, mapSize: 520, minLocked: true })
  const [mapLayoutMode, setMapLayoutMode] = useState<MapLayoutMode>('standard')
  const stageSizeRef = useRef(stageSize)
  const visualControlsOpen = displaySettings.circularVisual?.panelOpen === true
  const manualLabelPlacement = displaySettings.circularVisual?.manualLabelPlacement === true
  const outsideLabelFontSizePx = displaySettings.circularVisual?.outsideLabelFontSizePx ?? 12
  const outsideLabelLeaderGapPx = displaySettings.circularVisual?.outsideLabelLeaderGapPx ?? 6
  const verticalLabelRowGapPx = clampCircularVerticalLabelGapPx(displaySettings.circularVisual?.verticalLabelRowGapPx)
  const enzymeFontWeight = displaySettings.circularVisual?.enzymeFontWeight ?? 500
  const uniqueEnzymeFontWeight = displaySettings.circularVisual?.uniqueEnzymeFontWeight ?? 700
  const primerFontWeight = displaySettings.circularVisual?.primerFontWeight ?? 500
  const featureInlineFontSizePx = displaySettings.circularVisual?.featureInlineFontSizePx ?? 12
  const featureInlineFontWeight = displaySettings.circularVisual?.featureInlineFontWeight ?? 400
  const debugOptions = useMemo(() => parseCircularMapDebugOptions(typeof window === 'undefined' ? '' : window.location.search), [])
  const conceptControls = resolveConceptRouterSettings(debugOptions, displaySettings.labelRouting.concept)
  const [conceptSnapshot, setConceptSnapshot] = useState<ConceptRouterMetricsReport | null>(null)
  const [debugOpen, setDebugOpen] = useState(false)
  const [conceptStage, setConceptStage] = useState(debugOptions.conceptStage)
  const [previewGap, setPreviewGap] = useState<number | null>(null)
  const debugId = `${svgIdScope}-circular-router-debug`
  const toggleDebug = () => {
    setDebugOpen(!debugOpen)
    if (debugOpen) setConceptStage('curveNarrowed')
  }

  function patchConceptControls(patch: Partial<CircularConceptRoutingSettings>) {
    onDisplaySettingsChange?.((current) => ({
      ...current,
      labelRouting: {
        ...current.labelRouting,
        concept: { ...current.labelRouting.concept, ...patch },
      },
    }))
  }

  function patchCircularVisual(patch: Partial<CircularMapDisplaySettings['circularVisual']>) {
    onDisplaySettingsChange?.((current) => ({
      ...current,
      circularVisual: {
        ...current.circularVisual,
        ...patch,
      },
    }))
  }

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return

    let frameId: number | null = null
    let pendingTarget = stageSizeRef.current
    let settleTimer: number | null = null

    function normalizeTarget(width: number, height: number) {
      // Floor snaps only — never round up past the scrollport, or a V scrollbar
      // immediately forces a matching H scrollbar ("scrollbars for scrollbars").
      const normalizedWidth = Math.max(320, Math.floor(width))
      const normalizedHeight = Math.max(320, Math.floor(height))
      const rawMapSize = Math.max(320, Math.floor(Math.min(normalizedWidth, normalizedHeight)))
      const shortestViewportSide = Math.min(normalizedWidth, normalizedHeight)
      const minLocked = shortestViewportSide < MIN_ROUTING_MAP_SIZE
      return {
        width: Math.floor(normalizedWidth / 6) * 6,
        height: Math.floor(normalizedHeight / 6) * 6,
        mapSize: Math.max(MIN_ROUTING_MAP_SIZE, Math.floor(rawMapSize / 6) * 6),
        minLocked,
      }
    }

    function applySize(nextSize: typeof stageSizeRef.current) {
      if (frameId !== null) cancelAnimationFrame(frameId)
      frameId = requestAnimationFrame(() => {
        stageSizeRef.current = nextSize
        lastCircularStageSize = nextSize
        setStageSize((currentSize) =>
          currentSize.width === nextSize.width &&
          currentSize.height === nextSize.height &&
          currentSize.mapSize === nextSize.mapSize &&
          currentSize.minLocked === nextSize.minLocked
            ? currentSize
            : nextSize,
        )
      })
    }

    function scheduleApply() {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer)
        settleTimer = null
      }
      settleTimer = window.setTimeout(() => {
        applySize(pendingTarget)
        settleTimer = null
      }, 110)
    }

    function measuredStageHeight() {
      // Dense compact maps can alternate between needing a horizontal scrollbar and not
      // needing one. Reserve its thickness there; leave spacious map sizing unchanged.
      if (stage!.clientHeight >= 800) return stage!.clientHeight
      const style = window.getComputedStyle(stage!)
      const border = (value: string) => Number.parseFloat(value) || 0
      return stableCircularScrollportHeight({
        clientHeight: stage!.clientHeight, offsetHeight: stage!.offsetHeight,
        clientWidth: stage!.clientWidth, offsetWidth: stage!.offsetWidth,
        horizontalBorders: border(style.borderLeftWidth) + border(style.borderRightWidth),
        verticalBorders: border(style.borderTopWidth) + border(style.borderBottomWidth),
      })
    }

    const observer = new ResizeObserver(() => {
      // Measure the scroll host (with stable scrollbar-gutter), not the parent.
      const viewWidth = stage.clientWidth
      const viewHeight = measuredStageHeight()
      if (viewWidth < 32 || viewHeight < 32) return
      const targetSize = normalizeTarget(viewWidth, viewHeight)
      if (
        targetSize.width === pendingTarget.width &&
        targetSize.height === pendingTarget.height &&
        targetSize.mapSize === pendingTarget.mapSize &&
        targetSize.minLocked === pendingTarget.minLocked
      )
        return
      pendingTarget = targetSize
      scheduleApply()
    })

    if (stage.clientWidth >= 32 && stage.clientHeight >= 32) {
      pendingTarget = normalizeTarget(stage.clientWidth, measuredStageHeight())
      applySize(pendingTarget)
    } else if (lastCircularStageSize) {
      pendingTarget = lastCircularStageSize
      applySize(lastCircularStageSize)
    }

    observer.observe(stage)
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId)
      if (settleTimer !== null) window.clearTimeout(settleTimer)
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    if (mapLayoutMode === 'arcOverflow') return
    const frame = window.requestAnimationFrame(() => {
      const maxLeft = stage.scrollWidth - stage.clientWidth
      const maxTop = stage.scrollHeight - stage.clientHeight
      if (maxLeft > 0) stage.scrollLeft = maxLeft / 2
      if (maxTop > 0) stage.scrollTop = maxTop / 2
    })
    return () => window.cancelAnimationFrame(frame)
  }, [mapLayoutMode, stageSize.mapSize, stageSize.minLocked, stageSize.width, stageSize.height])

  return (
    <div className={`map-stage ${stageSize.minLocked ? 'is-min-locked' : ''}`} ref={stageRef}>
      {visualControlsOpen && onDisplaySettingsChange ? (
        <div className="elliptic-ring-gap-control circular-visual-controls" onPointerDown={(event) => event.stopPropagation()}>
          <ConceptRouterControlsPanel
            controls={conceptControls}
            publishControls={patchConceptControls}
            onGapPreview={setPreviewGap}
            referenceRadius={conceptSnapshot?.metrics?.referenceRadiusLocked ? conceptSnapshot.metrics.ring.autoRadius : undefined}
          />
          <label>
            <span className="elliptic-ring-gap-label">Outside label size {outsideLabelFontSizePx}px</span>
            <input
              type="range"
              min={8}
              max={16}
              step={1}
              value={outsideLabelFontSizePx}
              aria-label="Font size for outside circular map labels"
              onChange={(event) => patchCircularVisual({ outsideLabelFontSizePx: Number(event.target.value) })}
          />
          </label>
          <label>
            <span className="elliptic-ring-gap-label">Enzyme / primer leader gap {outsideLabelLeaderGapPx}px</span>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={outsideLabelLeaderGapPx}
              aria-label="Horizontal gap between circular enzyme and primer labels and their leaders"
              onChange={(event) => patchCircularVisual({ outsideLabelLeaderGapPx: Number(event.target.value) })}
          />
          </label>
          <label>
            <span className="elliptic-ring-gap-label">Vertical label row clearance {verticalLabelRowGapPx}px</span>
            <input
              type="range"
              min={0}
              max={8}
              step={0.5}
              value={verticalLabelRowGapPx}
              aria-label="Vertical clearance between circular outside-label rows"
              onChange={(event) => patchCircularVisual({ verticalLabelRowGapPx: Number(event.target.value) })}
          />
          </label>
          <label>
            <span className="elliptic-ring-gap-label">Enzyme weight {enzymeFontWeight}</span>
            <input
              type="range"
              min={400}
              max={800}
              step={100}
              value={enzymeFontWeight}
              aria-label="Font weight for normal restriction enzyme labels"
              onChange={(event) => patchCircularVisual({ enzymeFontWeight: Number(event.target.value) })}
          />
          </label>
          <label>
            <span className="elliptic-ring-gap-label">Unique enzyme weight {uniqueEnzymeFontWeight}</span>
            <input
              type="range"
              min={400}
              max={800}
              step={100}
              value={uniqueEnzymeFontWeight}
              aria-label="Font weight for unique restriction enzyme labels"
              onChange={(event) => patchCircularVisual({ uniqueEnzymeFontWeight: Number(event.target.value) })}
          />
          </label>
          <label>
            <span className="elliptic-ring-gap-label">Primer weight {primerFontWeight}</span>
            <input
              type="range"
              min={400}
              max={800}
              step={100}
              value={primerFontWeight}
              aria-label="Font weight for primer labels"
              onChange={(event) => patchCircularVisual({ primerFontWeight: Number(event.target.value) })}
          />
          </label>
          <div className="elliptic-ring-gap-divider" />
          <label>
            <span className="elliptic-ring-gap-label">Feature name size {featureInlineFontSizePx}px</span>
            <input
              type="range"
              min={8}
              max={16}
              step={1}
              value={featureInlineFontSizePx}
              aria-label="Font size for in-line feature names on the map"
              onChange={(event) => patchCircularVisual({ featureInlineFontSizePx: Number(event.target.value) })}
          />
          </label>
          <label>
            <span className="elliptic-ring-gap-label">Feature name weight {featureInlineFontWeight}</span>
            <input
              type="range"
              min={400}
              max={800}
              step={50}
              value={featureInlineFontWeight}
              aria-label="Font weight for in-line feature names on the map"
              onChange={(event) => patchCircularVisual({ featureInlineFontWeight: Number(event.target.value) })}
          />
          </label>
          <button
            type="button"
            className={`circular-manual-place-button ${manualLabelPlacement ? 'is-active' : ''}`}
            aria-pressed={manualLabelPlacement}
            onClick={() => patchCircularVisual({ manualLabelPlacement: !manualLabelPlacement })}
          >
            {manualLabelPlacement ? 'Done placing labels' : 'Manual label placement'}
          </button>
          <button type="button" aria-expanded={debugOpen} aria-controls={debugId} onClick={toggleDebug}>Debug</button>
          <div id={debugId} hidden={!debugOpen}>
            {debugOpen && (
              <ConceptRouterDashboard snapshot={conceptSnapshot} stage={conceptStage}
                onStageChange={setConceptStage} maxTurn={conceptControls.maxTurn} />
            )}
          </div>
          {onSaveVisualSettings || onRevertVisualSettings ? (
            <div className="visual-controls-footer">
              {onRevertVisualSettings ? (
                <button type="button" className="visual-controls-revert" onClick={onRevertVisualSettings}>
                  Revert to defaults
                </button>
              ) : null}
              {onSaveVisualSettings ? (
                <button type="button" className="visual-controls-save" onClick={onSaveVisualSettings}>
                  Save
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <PlasmidMap
        mapSize={stageSize.mapSize}
        viewportWidth={stageSize.width}
        viewportHeight={stageSize.height}
        minLocked={stageSize.minLocked}
        record={record}
        restrictionSites={restrictionSites}
        primerBindings={primerBindings}
        annotationFeatures={annotationFeatures}
        displaySettings={displaySettings}
        enzymePreferences={enzymePreferences}
        selectedRange={selectedRange}
        selectionCutStrandPair={selectionCutStrandPair}
        selectedFeatureId={selectedFeatureId}
        selectedFeatureIds={selectedFeatureIds}
        selectedPrimerId={selectedPrimerId}
        selectedPrimerIds={selectedPrimerIds}
        selectedRestrictionSites={selectedRestrictionSites}
        svgIdScope={svgIdScope}
        onSelect={onSelect}
        onRangeSelect={onRangeSelect}
        onExtendToBase={onExtendToBase}
        onPrimerSelect={onPrimerSelect}
        onRestrictionSelect={onRestrictionSelect}
        onEnzymeInfo={onEnzymeInfo}
        onFeatureEdit={onFeatureEdit}
        onFeatureOpenAsProtein={onFeatureOpenAsProtein}
        onPrimerEdit={onPrimerEdit}
        onLayoutModeChange={setMapLayoutMode}
        onConceptMetricsChange={visualControlsOpen ? setConceptSnapshot : undefined}
        conceptStageOverride={visualControlsOpen ? conceptStage : debugOptions.conceptStage}
        previewGap={visualControlsOpen ? previewGap : null}
        onRenameRecord={onRenameRecord}
        onEditMapLabel={onEditMapLabel}
      />
    </div>
  )
}
