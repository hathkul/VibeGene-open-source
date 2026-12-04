import { useLayoutEffect, useRef } from 'react'
import type { CircularConceptLayoutMetrics } from '../../domain/circularConceptRouter'
import type { MapLayoutMode } from './circularMapLayoutHelpers'

export type ConceptRouterMetricsReport = {
  metrics: CircularConceptLayoutMetrics | null
  route: MapLayoutMode
  placementFailure: boolean
  callouts: number
  mapViewport: { width: number; height: number }
}

/** Publish one immutable timing snapshot per freshly computed layout bundle. */
export function useConceptRouterMetricsReporter(
  computation: object,
  report: ConceptRouterMetricsReport | null,
  callback?: (report: ConceptRouterMetricsReport | null) => void,
) {
  const callbackRef = useRef(callback)
  const reportedComputation = useRef<object | null>(null)
  useLayoutEffect(() => { callbackRef.current = callback }, [callback])

  useLayoutEffect(() => {
    if (!callback) {
      reportedComputation.current = null
      return
    }
    if (reportedComputation.current === computation) return
    reportedComputation.current = computation
    callback(report)
  }, [callback, computation, report])

  useLayoutEffect(() => () => callbackRef.current?.(null), [])
}
