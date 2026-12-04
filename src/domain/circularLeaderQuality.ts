/**
 * Penalize long leaders. The term is mean leader length (stub plus the
 * elbow-to-label segment) divided by the window's short side, so a curve
 * that sits close to the ring beats one that only straightens bends.
 */
export const CIRCULAR_LAYOUT_LENGTH_WEIGHT = 1
/**
 * Penalize bends past 30° of deviation from straight. Measured on the stock
 * sample and three owner maps: 0.35 left the cost flat across radii, so pET
 * stayed at a 0.53 ring; 0.2 put about 14 leaders per map past 60°; 0.27
 * draws pET at a 0.58 to 0.67 ring with about 11.
 */
export const CIRCULAR_LAYOUT_BEND_WEIGHT = 0.27

/**
 * Automatic distance from the ring to the label curve at 12h and 6h.
 * Matches the arc router's pole floor.
 */
export const POLE_GAP_FLOOR_PX = 16

/**
 * Pole gap at which leader length outranks bend again. Below it, the two
 * weights trade places so a curve pinned to the ring is scored on its bends.
 */
export const POLE_GAP_OPEN_PX = 72

/**
 * 1 when the curve is on the pole floor, 0 once the pole gap reaches
 * {@link POLE_GAP_OPEN_PX}. An unknown gap stays at 0 so older costs are unchanged.
 */
export function poleGapWeightScale(poleGapPx: number | undefined) {
  if (poleGapPx === undefined || !Number.isFinite(poleGapPx)) return 0
  if (poleGapPx <= POLE_GAP_FLOOR_PX) return 1
  if (poleGapPx >= POLE_GAP_OPEN_PX) return 0
  return (POLE_GAP_OPEN_PX - poleGapPx) / (POLE_GAP_OPEN_PX - POLE_GAP_FLOOR_PX)
}

/**
 * Leader and bend weights for one drawn pole gap.
 *
 * A wide pole keeps the layout weights: leader length 1, bend 0.27. A pole
 * sitting on the ring trades them. An unknown gap keeps the layout weights.
 */
export function circularLeaderWeights(poleGapPx: number | undefined) {
  const scale = poleGapWeightScale(poleGapPx)
  const length = CIRCULAR_LAYOUT_LENGTH_WEIGHT +
    (CIRCULAR_LAYOUT_BEND_WEIGHT - CIRCULAR_LAYOUT_LENGTH_WEIGHT) * scale
  const bend = CIRCULAR_LAYOUT_BEND_WEIGHT +
    (CIRCULAR_LAYOUT_LENGTH_WEIGHT - CIRCULAR_LAYOUT_BEND_WEIGHT) * scale
  return { length, bend }
}

/** One squared step of bend penalty per 30° of deviation past the free 30°. */
export function leaderDeviationBendPenalty(deviationDegrees: number) {
  if (deviationDegrees <= 30) return 0
  const steps = (deviationDegrees - 30) / 30
  return steps * steps
}

/** Mean bend penalty. An empty leader set costs nothing. */
export function leaderDeviationBendCost(deviationDegrees: readonly number[]) {
  if (!deviationDegrees.length) return 0
  let sum = 0
  for (const deviation of deviationDegrees) sum += leaderDeviationBendPenalty(deviation)
  return sum / deviationDegrees.length
}
