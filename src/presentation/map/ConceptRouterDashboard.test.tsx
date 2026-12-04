// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { CircularConceptLayoutMetrics } from '../../domain/circularConceptRouter'
import { ConceptRouterControlsPanel, ConceptRouterDashboard } from './ConceptRouterDashboard'
import { layoutCircularConceptCalloutsStrict } from '../../domain/circularConceptRouter'
import { parseCircularMapDebugOptions, resolveConceptRouterSettings } from './circularMapDebugOptions'

describe('ConceptRouterDashboard', () => {
  it('shows the displayed fallback and unavailable metrics accurately', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      act(() => root.render(<ConceptRouterDashboard stage="curveNarrowed" maxTurn={75} onStageChange={() => {}} snapshot={{
        metrics: null, route: 'arcOverflow', placementFailure: true, callouts: 4,
        mapViewport: { width: 520, height: 480 },
      }} />))
      expect(host.textContent).toContain('Displayed route: concept (arcOverflow)')
      expect(host.textContent).toContain('placement failure reported')
      expect(host.textContent).toContain('telemetry is unavailable')
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })

  it('distinguishes stage viewport from layout bounds and shows aggregate settling metrics', () => {
    const metrics: CircularConceptLayoutMetrics = {
      layoutDimensions: { width: 700, height: 680 },
      center: { x: 350, y: 340 },
      poles: { top: 28, bottom: 652 },
      initialCurve: { width: 624, height: 624, radius: 312 },
      ringToLabelGap: { initialPx: 13, finalPx: 13 },
      overlapCountBeforePacking: 4,
      overlapCountAfterPacking: 0,
      angularDisplacementDegrees: { median: 1.5, maximum: 3 },
      ring: {
        initialRadius: 240, finalRadius: 220, shrink: 20, centerDisplacement: 0,
        initialCenter: { x: 350, y: 340 }, autoCenter: { x: 350, y: 340 }, finalCenter: { x: 350, y: 340 },
        minimumGapPx: 13, centeredRadius: 220, autoRadius: 220,
      },
      curveTransform: { initialWidth: 624, finalWidth: 600, height: 624, horizontalScale: 0.962 },
      timingsMs: { setup: 1, packing: 2, ringCalculation: 3, validation: 4, squeeze: 5, total: 16 },
      radiusSolve: {
        initialRadius: 300, finalRadius: 220, shrink: 80,
        routerInvocations: 3, routerCallsDurationMs: 48, solveDurationMs: 60,
      },
      execution: {
        durationMs: 72,
        scope: 'radius solve + final layout construction',
        radiusSolveCacheHit: false,
        radiusSolveReused: false,
        finalLayoutCacheHit: true,
      },
      centerOptimization: 'optimized',
    }
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      act(() => root.render(<ConceptRouterDashboard stage="curveNarrowed" maxTurn={75} onStageChange={() => {}} snapshot={{
        metrics, route: 'standard', placementFailure: false, callouts: 12,
        mapViewport: { width: 720, height: 690 },
      }} />))
      expect(host.textContent).toContain('Map stage viewport')
      expect(host.textContent).toContain('720.0 px × 690.0 px')
      expect(host.textContent).toContain('Router layout bounds')
      expect(host.textContent).toContain('700.0 px × 680.0 px')
      expect(host.textContent).toContain('Radius solve initial → final')
      expect(host.textContent).toContain('300.0 px → 220.0 px')
      expect(host.textContent).toContain('Router calls during radius solve')
      expect(host.textContent).toContain('Router time during radius solve')
      expect(host.textContent).toContain('Displayed route call total')
      expect(host.textContent).toContain('Ring calculation')
      expect(host.textContent).toContain('Closest ring-to-label gap at start → displayed stage')
      expect(host.textContent).toContain('Closest label gap to outer backbone path10.0 px')
      expect(host.textContent).toContain('Full map layout execution')
      expect(host.textContent).toContain('72.00 ms')
      expect(host.textContent).toContain('radius solve computed; final layout hit')
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })

  it('shows router-computed stage geometry and publishes a stage selection for the main map', () => {
    const routed = layoutCircularConceptCalloutsStrict({
      sites: [{ enzyme: { name: 'E1', notation: '', recognition: '', cutTop: 0, cutBottom: 0, type: 'II', overhang: { type: 'blunt', sequence: null, length: 0 }, manufacturers: [], notes: [] }, start: 250, end: 251, match: '', cutTop: 250, cutBottom: 250 }],
      sequenceLength: 1000, topology: 'circular', mapSize: 600, mapWidth: 800, mapHeight: 600,
      center: 400, centerX: 400, centerY: 300, radius: 280, outerFeatureOffset: 18,
    })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    let selectedStage = ''
    const controls = resolveConceptRouterSettings(parseCircularMapDebugOptions(''))
    let bendBalance = controls.bendBalance
    try {
      act(() => root.render(<>
        <ConceptRouterControlsPanel controls={controls} publishControls={(patch) => { bendBalance = patch.bendBalance ?? bendBalance }} onGapPreview={() => {}} />
        <ConceptRouterDashboard stage="curveNarrowed" maxTurn={75} onStageChange={(stage) => { selectedStage = stage }} snapshot={{
          metrics: routed.metrics, route: 'standard', placementFailure: routed.hasPlacementFailure, callouts: routed.callouts.length,
          mapViewport: { width: 800, height: 600 },
        }} />
      </>))
      expect(host.querySelector<HTMLInputElement>('input[aria-label="Leader turn target"]')?.value).toBe('75')
      expect(host.querySelector<HTMLInputElement>('input[aria-label="Minimum ring gap to labels and viewport edges"]')?.value).toBe('30')
      expect(host.querySelector('.concept-router-stage-map')).toBeNull()
      expect(host.textContent).toContain('actual routed labels')
      expect(host.textContent).toContain('Leaders before and after narrowing')
      expect(host.textContent).toContain('0.0° / 0.0° → 0.0° / 0.0°')
      expect(host.querySelector<HTMLInputElement>('input[aria-label="Leader turn target"]')?.step).toBe('1')
      const button = [...host.querySelectorAll('button')].find((item) => item.textContent === 'Radial initial')
      expect(button).toBeDefined()
      act(() => button!.click())
      expect(selectedStage).toBe('radialInitial')
      const selector = host.querySelector<HTMLSelectElement>('select[aria-label="Fan balancing"]')
      expect(selector?.value).toBe('average')
      act(() => {
        selector!.value = 'median'
        selector!.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(bendBalance).toBe('median')
      expect(selectedStage).toBe('radialInitial')
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })
})
