// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { CircularConceptLayoutMetrics } from '../../domain/circularConceptRouter'
import { useConceptRouterMetricsReporter, type ConceptRouterMetricsReport } from './useConceptRouterMetricsReporter'

function Harness({ computation, report, callback }: {
  computation: object
  report: ConceptRouterMetricsReport
  callback: (report: ConceptRouterMetricsReport | null) => void
}) {
  useConceptRouterMetricsReporter(computation, report, callback)
  return null
}

function report(durationMs: number): ConceptRouterMetricsReport {
  const metrics: CircularConceptLayoutMetrics = {
    layoutDimensions: { width: 2046, height: 1566 },
    center: { x: 1023, y: 783 },
    poles: { top: 12, bottom: 1554 },
    initialCurve: { width: 1514, height: 1542, radius: 771 },
    ringToLabelGap: { initialPx: 13, finalPx: 21.6 },
    overlapCountBeforePacking: 0,
    overlapCountAfterPacking: 0,
    angularDisplacementDegrees: { median: 0, maximum: 0 },
    ring: {
        initialRadius: 758, finalRadius: 749.4, shrink: 8.6, centerDisplacement: 0,
        initialCenter: { x: 1023, y: 783 }, autoCenter: { x: 1023, y: 783 }, finalCenter: { x: 1023, y: 783 },
        minimumGapPx: 13, centeredRadius: 749.4, autoRadius: 749.4,
      },
    curveTransform: { initialWidth: 1514, finalWidth: 1514, height: 1542, horizontalScale: 1 },
    timingsMs: { setup: 1, packing: 1, ringCalculation: 1, validation: 1, squeeze: 0, total: 4 },
    execution: {
      durationMs,
      scope: 'radius solve + final layout construction',
      radiusSolveCacheHit: false,
      radiusSolveReused: durationMs === 12,
      finalLayoutCacheHit: false,
    },
    centerOptimization: 'optimized',
  }
  return { metrics, route: 'standard', placementFailure: false, callouts: 1, mapViewport: { width: 2046, height: 1566 } }
}

describe('useConceptRouterMetricsReporter', () => {
  it('keeps a computation snapshot stable across parent rerenders and reports only fresh bundles', async () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    const callback = vi.fn()
    const reusedBundle = {}
    try {
      act(() => root.render(<Harness computation={reusedBundle} report={report(12)} callback={callback} />))
      await new Promise((resolve) => setTimeout(resolve, 20))
      act(() => root.render(<Harness computation={reusedBundle} report={report(12)} callback={callback} />))
      expect(callback).toHaveBeenCalledTimes(1)
      expect(callback.mock.calls[0]?.[0]?.metrics?.execution?.durationMs).toBe(12)
      expect(callback.mock.calls[0]?.[0]?.metrics?.execution?.radiusSolveReused).toBe(true)

      const freshBundle = {}
      act(() => root.render(<Harness computation={freshBundle} report={report(7)} callback={callback} />))
      expect(callback).toHaveBeenCalledTimes(2)
      expect(callback.mock.calls[1]?.[0]?.metrics?.execution?.durationMs).toBe(7)
      expect(callback.mock.calls[1]?.[0]?.metrics?.execution?.radiusSolveReused).toBe(false)
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })
})
