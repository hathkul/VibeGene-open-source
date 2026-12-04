export const CIRCULAR_FEATURE_TRACK_START_PX = 36
export const CIRCULAR_FEATURE_HALF_WIDTH_PX = 7.75

/** Reserve the stable vertical scrollbar gutter's thickness for a possible horizontal bar.
 * This prevents the route itself from changing the height used to select that route.
 */
export function stableCircularScrollportHeight(input: {
  clientHeight: number
  offsetHeight: number
  clientWidth: number
  offsetWidth: number
  horizontalBorders: number
  verticalBorders: number
}): number {
  const verticalGutter = Math.max(0, input.offsetWidth - input.clientWidth - input.horizontalBorders)
  const horizontalBar = Math.max(0, input.offsetHeight - input.clientHeight - input.verticalBorders)
  return Math.max(0, input.clientHeight - Math.max(0, verticalGutter - horizontalBar))
}

/** Feature rows allowed by the actual pane size. */
export function circularFeatureLevelLimitForViewport(shortSide: number) {
  // Dialog panes (restriction cloning, PCR, …) are often ~400–550px. A hard 0
  // here used to clamp every overlapping feature onto the outer ring.
  if (shortSide < 320) return 1
  if (shortSide < 560) return 2
  if (shortSide < 780) return 3
  if (shortSide < 980) return 4
  if (shortSide < 1180) return 6
  return Number.POSITIVE_INFINITY
}

/** Feature rows allowed by the ring's clear inner area. */
export function circularFeatureLevelLimitForRadius(radius: number) {
  if (radius < 120) return 1
  if (radius < 180) return 2
  if (radius < 240) return 3
  if (radius < 320) return 4
  if (radius < 400) return 6
  return Number.POSITIVE_INFINITY
}

export function circularFeatureLevelLimit(shortSide: number, radius: number) {
  return Math.min(
    circularFeatureLevelLimitForViewport(shortSide),
    circularFeatureLevelLimitForRadius(radius),
  )
}

/** Feature density starts with an estimate of the available inner disk. */
export function circularMapFeaturePolicy(viewportWidth: number, viewportHeight: number) {
  const shortSide = Math.max(1, Math.min(viewportWidth, viewportHeight))
  const estimatedRadius = Math.max(32, Math.floor(shortSide * 0.4))
  return {
    shortSide,
    hardMinRadius: Math.max(24, Math.floor(shortSide * 0.08)),
    featureLevelLimit: circularFeatureLevelLimit(shortSide, estimatedRadius),
  }
}

/**
 * Decide whether the plasmid name fits inside the ring's clear central disk.
 *
 * This is deliberately a pure geometry test: it depends only on the ring size and the feature
 * rows actually drawn (`innerContentRadius` is the distance from the ring center to the innermost
 * drawn feature body / inward label). It must NOT depend on viewport height — shrinking the window
 * vertically without changing the ring or its feature rows must not move the title out of center.
 */
export function circularMapTitleFitsInsideRing(input: {
  /** Distance from the ring center to the innermost drawn content (feature body or inward label). */
  innerContentRadius: number
  titleWidth: number
  padding?: number
  minClearRadius?: number
}) {
  const padding = input.padding ?? 16
  const minClearRadius = input.minClearRadius ?? 36
  const clearRadius = input.innerContentRadius - padding
  return clearRadius >= minClearRadius && input.titleWidth <= clearRadius * 2
}
