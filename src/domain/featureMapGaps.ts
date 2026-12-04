import type { Strand } from './types'

/**
 * Gap connectors must not join halves produced by linearizing a wrap-around feature
 * (they would otherwise draw a long chord across the open horseshoe / molecule middle).
 */
export function shouldSkipFeatureGapConnector(
  current: { start: number; end: number; originWrapSplit?: boolean },
  next: { start: number; end: number; originWrapSplit?: boolean },
  sequenceLength: number,
): boolean {
  if (current.originWrapSplit && next.originWrapSplit) return true
  // Fallback for wrap halves without the flag (e.g. drawable split of a still-wrapped location).
  return (
    (current.start === 0 && next.end === sequenceLength) || (current.end === sequenceLength && next.start === 0)
  )
}

export function buildFeatureGapConnectors(
  segments: Array<{
    featureId: string
    start: number
    end: number
    level: number
    strand: Strand
    locationCount: number
    originWrapSplit?: boolean
  }>,
  sequenceLength: number,
): Array<{ featureId: string; start: number; end: number; level: number; strand: Strand }> {
  const byFeature = new Map<string, typeof segments>()
  segments.forEach((segment) => {
    if (segment.locationCount <= 1) return
    const list = byFeature.get(segment.featureId) ?? []
    list.push(segment)
    byFeature.set(segment.featureId, list)
  })

  const connectors: Array<{ featureId: string; start: number; end: number; level: number; strand: Strand }> = []
  byFeature.forEach((featureSegments, featureId) => {
    const strand = featureSegments[0]?.strand ?? 'forward'
    const ordered = [...featureSegments].sort((a, b) => (strand === 'reverse' ? b.start - a.start : a.start - b.start))
    for (let index = 0; index < ordered.length - 1; index += 1) {
      const current = ordered[index]
      const next = ordered[index + 1]
      if (shouldSkipFeatureGapConnector(current, next, sequenceLength)) continue
      // Connector geometry is always expressed left-to-right in sequence
      // coordinates, even when feature segments are ordered 5′→3′ on the
      // reverse strand.
      const gapStart = Math.min(current.end, next.end)
      const gapEnd = Math.max(current.start, next.start)
      if (gapEnd <= gapStart) continue
      // Another feature sitting in the join is the sequence-pane "in frame with"
      // span. A dashed bridge across that body reads as a frame line through it.
      const blockers = segments.filter((segment) =>
        segment.featureId !== featureId && Math.floor(segment.level) === Math.floor(current.level),
      )
      const open = subtractOccupiedRanges(
        gapStart,
        gapEnd,
        blockers.flatMap((segment) => occupiedPieces(segment, sequenceLength)),
      )
      for (const piece of open) {
        connectors.push({ featureId, start: piece.start, end: piece.end, level: current.level, strand })
      }
    }
  })
  return connectors
}

function occupiedPieces(segment: { start: number; end: number }, sequenceLength: number) {
  if (segment.end > segment.start) return [{ start: segment.start, end: segment.end }]
  if (segment.start === segment.end) return []
  return [
    { start: segment.start, end: sequenceLength },
    { start: 0, end: segment.end },
  ]
}

/** Parts of [gapStart, gapEnd) that no other feature body covers. */
function subtractOccupiedRanges(
  gapStart: number,
  gapEnd: number,
  occupied: Array<{ start: number; end: number }>,
) {
  const cuts = occupied
    .map((range) => ({
      start: Math.max(gapStart, range.start),
      end: Math.min(gapEnd, range.end),
    }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const open: Array<{ start: number; end: number }> = []
  let cursor = gapStart
  for (const cut of cuts) {
    if (cut.start > cursor) open.push({ start: cursor, end: cut.start })
    cursor = Math.max(cursor, cut.end)
  }
  if (cursor < gapEnd) open.push({ start: cursor, end: gapEnd })
  return open
}
