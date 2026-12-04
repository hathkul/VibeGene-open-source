import type { CircularConceptRoutingSettings } from '../../domain/circularConceptRouter'
import type { EnzymeCallout } from '../../domain/mapLayout'
import { CIRCULAR_BACKBONE_HALF_WIDTH_PX } from '../../domain/circularMapGeometry'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CONCEPT_DEFAULT_RING_GAP_PX, CONCEPT_MIN_RING_GAP_LIMIT, CONCEPT_POLAR_SHOULDER_INSET_MAX_PERCENT, CONCEPT_RING_CENTER_OFFSET_LIMIT } from './circularMapDebugOptions'
import type { ConceptRouterStageName } from './conceptRouterStageView'
import type { ConceptRouterMetricsReport } from './useConceptRouterMetricsReporter'

function px(value: number | null) { return value === null ? '—' : `${value.toFixed(1)} px` }
function signedPx(value: number) { return `${value > 0 ? '+' : ''}${px(value)}` }
function position(point: { x: number; y: number }) { return `(${px(point.x)}, ${px(point.y)})` }
function ms(value: number) { return `${value.toFixed(2)} ms` }
function degrees(value: number) { return `${value.toFixed(1)}°` }

function describeLeaders(callouts: readonly EnzymeCallout[], target = 180) {
  const lengths: number[] = []
  const turns: number[] = []
  for (const { anchor, elbow, connectorEnd } of callouts) {
    const stubX = elbow.x - anchor.x
    const stubY = elbow.y - anchor.y
    const leaderX = connectorEnd.x - elbow.x
    const leaderY = connectorEnd.y - elbow.y
    lengths.push(Math.hypot(stubX, stubY) + Math.hypot(leaderX, leaderY))
    const cross = stubX * leaderY - stubY * leaderX
    const dot = stubX * leaderX + stubY * leaderY
    turns.push(Math.atan2(Math.abs(cross), dot) * 180 / Math.PI)
  }
  const summarize = (values: number[], format: (value: number) => string) => {
    values.sort((a, b) => a - b)
    const median = (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2
    return `${format(median)} / ${format(values.at(-1)!)}`
  }
  return callouts.length ? {
    lengths: summarize(lengths, px),
    turns: summarize(turns, degrees),
    averageTurn: degrees(turns.reduce((sum, turn) => sum + turn, 0) / turns.length),
    overTarget: turns.filter((turn) => turn > target + 1e-4).length,
  } : null
}

export function ConceptRouterControlsPanel({
  controls, publishControls, onGapPreview, referenceRadius,
}: {
  controls: CircularConceptRoutingSettings
  publishControls: (change: Partial<CircularConceptRoutingSettings>) => void
  onGapPreview: (gap: number | null) => void
  referenceRadius?: number
}) {
  const updateRef = useRef(publishControls)
  const previewRef = useRef(onGapPreview)
  useLayoutEffect(() => {
    updateRef.current = publishControls
    previewRef.current = onGapPreview
  }, [onGapPreview, publishControls])
  const gapDrag = useRef<{ pointerId: number; gap: number | null } | null>(null)
  const [previewGap, setPreviewGap] = useState<number | null>(null)
  useEffect(() => {
    const finish = (event: Event) => {
      const drag = gapDrag.current
      if (!drag || ('pointerId' in event && event.pointerId !== drag.pointerId)) return
      gapDrag.current = null
      setPreviewGap(null)
      if (drag.gap === null) return
      const minGap = drag.gap
      updateRef.current({ minGap })
      previewRef.current(null)
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
    return () => {
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
      if (gapDrag.current?.gap != null) previewRef.current(null)
    }
  }, [])
  const { maxTurn, ringOffset, centerOffsetX, centerOffsetY, minGap, polarShoulderInsetPercent, bendBalance } = controls
  return (
    <div className="concept-router-controls">
      <label>Fan balancing
        <select aria-label="Fan balancing" value={bendBalance} onChange={(event) => publishControls({ bendBalance: event.currentTarget.value === 'median' ? 'median' : 'average' })}>
          <option value="average">Average bend</option>
          <option value="median">Median bend</option>
        </select>
      </label>
      <label>Leader turn target {maxTurn}° (inside bend {180 - maxTurn}°)
        <input aria-label="Leader turn target" type="number" min="0" max="120" step="1" value={maxTurn} onChange={(event) => publishControls({ maxTurn: Math.max(0, Math.min(120, Number(event.currentTarget.value) || 0)) })} />
        <input aria-label="Leader turn target slider" type="range" min="0" max="120" step="1" value={maxTurn} onChange={(event) => publishControls({ maxTurn: Number(event.currentTarget.value) })} />
      </label>
      <label>Ring radius offset from calculated largest valid radius: {ringOffset > 0 ? '+' : ''}{ringOffset} px
        <input aria-label="Ring radius offset" type="range" min="-240" max="240" step="12" value={ringOffset} disabled={referenceRadius !== undefined} onChange={(event) => publishControls({ ringOffset: Number(event.currentTarget.value) })} />
      </label>
      {referenceRadius !== undefined && <p>Fallback ring radius fixed at {px(referenceRadius)}.</p>}
      <label>Ring center offset X from automatic center: {signedPx(centerOffsetX)}
        <input aria-label="Ring center offset X" type="range" min={-CONCEPT_RING_CENTER_OFFSET_LIMIT} max={CONCEPT_RING_CENTER_OFFSET_LIMIT} step="1" value={centerOffsetX} onChange={(event) => publishControls({ centerOffsetX: Number(event.currentTarget.value) })} />
      </label>
      <label>Ring center offset Y from automatic center: {signedPx(centerOffsetY)}
        <input aria-label="Ring center offset Y" type="range" min={-CONCEPT_RING_CENTER_OFFSET_LIMIT} max={CONCEPT_RING_CENTER_OFFSET_LIMIT} step="1" value={centerOffsetY} onChange={(event) => publishControls({ centerOffsetY: Number(event.currentTarget.value) })} />
      </label>
      <button type="button" disabled={centerOffsetX === 0 && centerOffsetY === 0} onClick={() => publishControls({ centerOffsetX: 0, centerOffsetY: 0 })}>Reset center offsets</button>
      <label>Minimum ring gap to labels and viewport edges: {px(previewGap ?? minGap)}
        <input aria-label="Minimum ring gap to labels and viewport edges" type="range" min="1" max={CONCEPT_MIN_RING_GAP_LIMIT} step="1" value={previewGap ?? minGap}
          onPointerDown={(event) => {
            if (event.isPrimary && event.button === 0) gapDrag.current = { pointerId: event.pointerId, gap: null }
          }}
          onChange={(event) => {
            const gap = Number(event.currentTarget.value)
            const drag = gapDrag.current
            if (!drag) { publishControls({ minGap: gap }); return }
            drag.gap = gap
            setPreviewGap(gap)
            onGapPreview(gap)
          }} />
      </label>
      {previewGap !== null && <p>Collision checks and curve narrowing run on release.</p>}
      <button type="button" disabled={minGap === CONCEPT_DEFAULT_RING_GAP_PX} onClick={() => publishControls({ minGap: CONCEPT_DEFAULT_RING_GAP_PX })}>Reset gap to {CONCEPT_DEFAULT_RING_GAP_PX} px</button>
      <label>Polar shoulder inset {polarShoulderInsetPercent}% of curve half-width
        <input aria-label="Polar shoulder inset" type="range" min="0" max={CONCEPT_POLAR_SHOULDER_INSET_MAX_PERCENT} step="0.5" value={polarShoulderInsetPercent} onChange={(event) => publishControls({ polarShoulderInsetPercent: Number(event.currentTarget.value) })} />
      </label>
    </div>
  )
}

export function ConceptRouterDashboard({ snapshot, stage, onStageChange, maxTurn }: {
  snapshot: ConceptRouterMetricsReport | null
  stage: ConceptRouterStageName
  onStageChange: (stage: ConceptRouterStageName) => void
  maxTurn: number
}) {
  const metrics = snapshot?.metrics
  const stages = metrics?.stages
  const stageView = stages?.[stage]
  const overTarget = metrics?.bendTargetRelaxed && stageView ? describeLeaders(stageView.callouts, maxTurn)?.overTarget : 0
  const shoulderTrial = metrics?.polarShoulderTrial
  const solvedLeaders = stages && describeLeaders(stages.ringSolved.callouts)
  const narrowedLeaders = stages && describeLeaders(stages.curveNarrowed.callouts)
  return (
    <section className="concept-router-dashboard" aria-label="Concept router monitoring">
      {!snapshot ? <p>Waiting for the displayed circular map route.</p> : (
        <>
          <p className="concept-router-status">
            Displayed route: <strong>{`concept (${snapshot.route})`}</strong>
            {' · '}{snapshot.callouts} callouts
            {' · '}{snapshot.placementFailure ? 'placement failure reported' : 'no placement failure reported'}
          </p>
          {!metrics ? <p>Concept-stage telemetry is unavailable for this displayed fallback route.</p> : (
            <>
              {stages ? <>
                <h3>Routing stages</h3>
                <div role="group" aria-label="Display routing stage">
                  {([
                    ['radialInitial', 'Radial initial'],
                    ['overlapCleared', 'Overlaps cleared'],
                    ['ringSolved', 'Ring solved'],
                    ['curveNarrowed', 'Curve narrowed'],
                  ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={stage === value} onClick={() => onStageChange(value)}>{label}</button>)}
                </div>
                {shoulderTrial ? (
                  <p role="status">{`Step 4 shoulder test, upper ${px(shoulderTrial.upper)}, lower ${px(shoulderTrial.lower)}. ${shoulderTrial.status === 'accepted'
                    ? 'Accepted.'
                    : shoulderTrial.status === 'invalid' ? `Rejected (${shoulderTrial.violations?.join(', ')}).` : 'Rejected on leader quality.'}${shoulderTrial.meanLengthAfter !== undefined
                    ? ` Mean leader length ${px(shoulderTrial.meanLengthBefore)} → ${px(shoulderTrial.meanLengthAfter)}.`
                    : ''}`}</p>
                ) : null}
                {stageView ? <>
                  <p>{stageView.callouts.length} actual routed labels · ring radius {px(stageView.ringRadius)} · equatorial width {px(stageView.axis * 2)} · {stageView.placementFailure ? 'constraint violations reported' : 'no placement failure reported'}</p>
                  {stageView.violations.length ? <ul aria-label="Stage constraint violations">{stageView.violations.map((violation) => <li key={violation}>{violation}</li>)}</ul> : null}
                  {overTarget ? <p>{overTarget} leaders exceed the {degrees(maxTurn)} bend target. The fallback keeps them visible.</p> : null}
                </> : null}
              </> : null}
              <h3>Viewport and curve</h3>
              <dl>
                <dt>Map stage viewport</dt><dd>{px(snapshot.mapViewport.width)} × {px(snapshot.mapViewport.height)}</dd>
                <dt>Router layout bounds</dt><dd>{px(metrics.layoutDimensions.width)} × {px(metrics.layoutDimensions.height)}</dd>
                <dt>Label curve center</dt><dd>{position(metrics.center)}</dd>
                <dt>Automatic ring center</dt><dd>{position(metrics.ring.autoCenter)}</dd>
                <dt>Displayed ring center</dt><dd>{position(metrics.ring.finalCenter)}</dd>
                <dt>Fixed poles</dt><dd>top {px(metrics.poles.top)}, bottom {px(metrics.poles.bottom)}</dd>
                {metrics.poleStretchPx && <><dt>Fallback pole extension</dt><dd>top {px(metrics.poleStretchPx.upper)}, bottom {px(metrics.poleStretchPx.lower)}</dd></>}
                <dt>Initial curve radius</dt><dd>{px(metrics.initialCurve.radius)}</dd>
                <dt>Initial curve</dt><dd>{px(metrics.initialCurve.width)} × {px(metrics.initialCurve.height)}</dd>
              </dl>
              <h3>Label packing</h3>
              <dl>
                <dt>Overlapping pairs before / after</dt><dd>{metrics.overlapCountBeforePacking} / {metrics.overlapCountAfterPacking}</dd>
                <dt>Angular displacement median / max</dt><dd>{metrics.angularDisplacementDegrees.median.toFixed(2)}° / {metrics.angularDisplacementDegrees.maximum.toFixed(2)}°</dd>
              </dl>
              <h3>Ring and curve result</h3>
              <dl>
                <dt>Starting ring radius → displayed stage</dt><dd>{px(metrics.ring.initialRadius)} → {px(metrics.ring.finalRadius)}</dd>
                <dt>Radius change from start</dt><dd>{px(metrics.ring.shrink)}</dd>
                {metrics.radiusSolve ? <>
                  <dt>Radius solve initial → final (canonical route)</dt><dd>{px(metrics.radiusSolve.initialRadius)} → {px(metrics.radiusSolve.finalRadius)}</dd>
                  <dt>Radius solve shrink</dt><dd>{px(metrics.radiusSolve.shrink)}</dd>
                  <dt>Router calls during radius solve</dt><dd>{metrics.radiusSolve.routerInvocations}</dd>
                </> : null}
                <dt>Ring center displacement</dt><dd>{px(metrics.ring.centerDisplacement)} ({signedPx(metrics.ring.finalCenter.x - metrics.ring.initialCenter.x)} X, {signedPx(metrics.ring.finalCenter.y - metrics.ring.initialCenter.y)} Y)</dd>
                <dt>Largest radius centered → automatic</dt><dd>{px(metrics.ring.centeredRadius)} → {px(metrics.ring.autoRadius)}</dd>
                <dt>Requested minimum centerline gap</dt><dd>{px(metrics.ring.minimumGapPx)}</dd>
                <dt>Closest ring-to-label gap at start → displayed stage</dt><dd>{px(metrics.ringToLabelGap.initialPx)} → {px(metrics.ringToLabelGap.finalPx)}</dd>
                <dt>Closest label gap to outer backbone path</dt><dd>{px(metrics.ringToLabelGap.finalPx === null ? null : metrics.ringToLabelGap.finalPx - CIRCULAR_BACKBONE_HALF_WIDTH_PX)}</dd>
                <dt>Equatorial width initial → final</dt><dd>{px(metrics.curveTransform.initialWidth)} → {px(metrics.curveTransform.finalWidth)}</dd>
                <dt>Left / right distance from curve center at equator</dt><dd>{px(metrics.curveTransform.halfWidths?.left ?? metrics.curveTransform.finalWidth / 2)} / {px(metrics.curveTransform.halfWidths?.right ?? metrics.curveTransform.finalWidth / 2)}</dd>
                <dt>Curve height / horizontal scale</dt><dd>{px(metrics.curveTransform.height)} / {metrics.curveTransform.horizontalScale.toFixed(3)}×</dd>
              </dl>
              {solvedLeaders && narrowedLeaders ? <>
                <h3>Leaders before and after narrowing</h3>
                <dl>
                  <dt>Length median / max</dt><dd>{solvedLeaders.lengths} → {narrowedLeaders.lengths}</dd>
                  <dt>Turn average</dt><dd>{solvedLeaders.averageTurn} → {narrowedLeaders.averageTurn}</dd>
                  <dt>Turn median / max</dt><dd>{solvedLeaders.turns} → {narrowedLeaders.turns}</dd>
                </dl>
              </> : null}
              <h3>Measured execution</h3>
              <dl>
                <dt>Setup and fixed poles</dt><dd>{ms(metrics.timingsMs.setup)}</dd>
                <dt>Overlap packing</dt><dd>{ms(metrics.timingsMs.packing)}</dd>
                <dt>Ring calculation</dt><dd>{ms(metrics.timingsMs.ringCalculation)}</dd>
                <dt>Initial route validation</dt><dd>{ms(metrics.timingsMs.validation)}</dd>
                <dt>Curve squeeze and fan balancing</dt><dd>{ms(metrics.timingsMs.squeeze)}</dd>
                <dt>Displayed route call total</dt><dd>{ms(metrics.timingsMs.total)}</dd>
                {metrics.execution ? <>
                  <dt>Full map layout execution</dt><dd>{ms(metrics.execution.durationMs)}</dd>
                  <dt>Execution scope</dt><dd>{metrics.execution.scope}</dd>
                  <dt>Layout cache paths</dt><dd>radius solve {metrics.execution.radiusSolveCacheHit ? 'cache hit' : metrics.execution.radiusSolveReused ? 'reused' : 'computed'}; final layout {metrics.execution.finalLayoutCacheHit ? 'hit' : 'computed'}</dd>
                </> : null}
                {metrics.radiusSolve ? <>
                  <dt>Router time during radius solve</dt><dd>{ms(metrics.radiusSolve.routerCallsDurationMs)}</dd>
                  <dt>Radius solve total</dt><dd>{ms(metrics.radiusSolve.solveDurationMs)}</dd>
                </> : null}
              </dl>
              <p>Center optimization: {metrics.centerOptimization}. If placement still fails after extending the layout, the dashboard reports the remaining constraints.</p>
            </>
          )}
        </>
      )}
    </section>
  )
}
