import type { CircularConceptRoutingSettings } from '../../domain/circularConceptRouter'
import type { EnzymeCalloutLayoutInput } from '../../domain/mapLayout'

export type CircularMapDebugOptions = {
  routerBenchmarkEnabled: boolean
  routerProfileEnabled: boolean
  routerDebugEnabled: boolean
  conceptMaxLeaderTurnDegrees: number
  conceptRingRadiusOffsetPx: number
  conceptRingCenterOffsetX: number
  conceptRingCenterOffsetY: number
  conceptMinRingGapPx: number
  conceptPolarShoulderInsetPercent: number
  conceptBendBalance: NonNullable<EnzymeCalloutLayoutInput['conceptBendBalance']>
  conceptStage: 'radialInitial' | 'overlapCleared' | 'ringSolved' | 'curveNarrowed'
}

export const CONCEPT_RING_CENTER_OFFSET_LIMIT = 120
export const CONCEPT_MIN_RING_GAP_LIMIT = 120
export const CONCEPT_POLAR_SHOULDER_INSET_MAX_PERCENT = 25

export const CONCEPT_DEFAULT_MAX_TURN = 75
export const CONCEPT_DEFAULT_RING_GAP_PX = 30

export function resolveConceptRouterSettings(
  options: CircularMapDebugOptions,
  saved?: Partial<CircularConceptRoutingSettings>,
): CircularConceptRoutingSettings {
  const setting = (value: number | undefined, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
  return {
    maxTurn: setting(saved?.maxTurn, options.conceptMaxLeaderTurnDegrees, 0, 120),
    ringOffset: setting(saved?.ringOffset, options.conceptRingRadiusOffsetPx, -240, 240),
    centerOffsetX: setting(saved?.centerOffsetX, options.conceptRingCenterOffsetX, -CONCEPT_RING_CENTER_OFFSET_LIMIT, CONCEPT_RING_CENTER_OFFSET_LIMIT),
    centerOffsetY: setting(saved?.centerOffsetY, options.conceptRingCenterOffsetY, -CONCEPT_RING_CENTER_OFFSET_LIMIT, CONCEPT_RING_CENTER_OFFSET_LIMIT),
    minGap: setting(saved?.minGap, options.conceptMinRingGapPx, 1, CONCEPT_MIN_RING_GAP_LIMIT),
    polarShoulderInsetPercent: setting(saved?.polarShoulderInsetPercent, options.conceptPolarShoulderInsetPercent, 0, CONCEPT_POLAR_SHOULDER_INSET_MAX_PERCENT),
    bendBalance: saved?.bendBalance === 'average' || saved?.bendBalance === 'median' ? saved.bendBalance : options.conceptBendBalance,
  }
}

/** Parse opt-in map diagnostics without coupling the renderer to window globals. */
export function parseCircularMapDebugOptions(search: string): CircularMapDebugOptions {
  const params = new URLSearchParams(search)
  const parseFlag = (name: string) => params.get(name) === '1'
  const bounded = (name: string, fallback: number, min: number, max: number) => {
    const value = Number(params.get(name) ?? fallback)
    return Math.max(min, Math.min(max, Number.isFinite(value) ? value : fallback))
  }
  return {
    routerBenchmarkEnabled: parseFlag('routerBenchmark'),
    routerProfileEnabled: parseFlag('routerProfile'),
    routerDebugEnabled: parseFlag('routerDebug'),
    conceptMaxLeaderTurnDegrees: bounded('conceptMaxTurn', CONCEPT_DEFAULT_MAX_TURN, 0, 120),
    conceptRingRadiusOffsetPx: Math.max(-240, Math.min(240, Math.round((Number(params.get('conceptRingOffset') ?? 0) || 0) / 12) * 12)),
    conceptRingCenterOffsetX: bounded('conceptRingCenterOffsetX', 0, -CONCEPT_RING_CENTER_OFFSET_LIMIT, CONCEPT_RING_CENTER_OFFSET_LIMIT),
    conceptRingCenterOffsetY: bounded('conceptRingCenterOffsetY', 0, -CONCEPT_RING_CENTER_OFFSET_LIMIT, CONCEPT_RING_CENTER_OFFSET_LIMIT),
    conceptMinRingGapPx: bounded('conceptMinRingGap', CONCEPT_DEFAULT_RING_GAP_PX, 1, CONCEPT_MIN_RING_GAP_LIMIT),
    conceptPolarShoulderInsetPercent: bounded('conceptPolarShoulderInsetPercent', 0, 0, CONCEPT_POLAR_SHOULDER_INSET_MAX_PERCENT),
    conceptBendBalance: params.get('conceptBendBalance') === 'median' ? 'median' : 'average',
    conceptStage: (['radialInitial', 'overlapCleared', 'ringSolved', 'curveNarrowed'].includes(params.get('conceptStage') ?? '')
      ? params.get('conceptStage')
      : 'curveNarrowed') as CircularMapDebugOptions['conceptStage'],
  }
}
