import type { Box, Point } from '../../domain/mapLayout'

/** The center of the circle fitted against the label's leader-facing edge. */
export function conceptLeaderTarget(box: Box, side: 'left' | 'right'): Point {
  const radius = Math.min((box.bottom - box.top) / 2, (box.right - box.left) / 2)
  return {
    x: side === 'right' ? box.left + radius : box.right - radius,
    y: (box.top + box.bottom) / 2,
  }
}

/** Clip the segment aimed at the inset circle's center at the label rectangle. */
export function conceptLeaderPaintEnd(box: Box, elbow: Point, side: 'left' | 'right'): Point {
  const target = conceptLeaderTarget(box, side)
  const dx = target.x - elbow.x
  const dy = target.y - elbow.y
  let entry = 0
  if (elbow.x < box.left && dx > 0) entry = Math.max(entry, (box.left - elbow.x) / dx)
  if (elbow.x > box.right && dx < 0) entry = Math.max(entry, (box.right - elbow.x) / dx)
  if (elbow.y < box.top && dy > 0) entry = Math.max(entry, (box.top - elbow.y) / dy)
  if (elbow.y > box.bottom && dy < 0) entry = Math.max(entry, (box.bottom - elbow.y) / dy)
  return { x: elbow.x + entry * dx, y: elbow.y + entry * dy }
}

/** Stop the visible leader at the first entry into its own label box. */
export function conceptLeaderPoints(anchor: Point, elbow: Point, box: Box, side: 'left' | 'right'): string {
  const inside = (point: Point) => point.x >= box.left && point.x <= box.right &&
    point.y >= box.top && point.y <= box.bottom
  if (inside(anchor)) return ''

  const dx = elbow.x - anchor.x, dy = elbow.y - anchor.y
  const fullLeader = () => `${formatPoint(anchor)} ${formatPoint(elbow)} ${formatPoint(conceptLeaderPaintEnd(box, elbow, side))}`
  let entry = 0, exit = 1
  for (const [origin, delta, low, high] of [
    [anchor.x, dx, box.left, box.right],
    [anchor.y, dy, box.top, box.bottom],
  ] as const) {
    if (Math.abs(delta) < 1e-12) {
      if (origin < low || origin > high) return fullLeader()
      continue
    }
    const first = (low - origin) / delta
    const second = (high - origin) / delta
    entry = Math.max(entry, Math.min(first, second))
    exit = Math.min(exit, Math.max(first, second))
  }
  if (entry <= exit && exit >= 0 && entry <= 1) {
    return `${anchor.x},${anchor.y} ${anchor.x + entry * dx},${anchor.y + entry * dy}`
  }
  return fullLeader()
}

function formatPoint(point: Point) {
  return `${point.x},${point.y}`
}

export const CIRCULAR_POLE_GLYPH_CONTACT_ALLOWANCE_PX = 2

/** Air between a leader tip and the measured glyph. */
export const CIRCULAR_LEADER_INK_CLEARANCE_PX = 3
/** The layout box is 1px taller than the measured glyphs, split above and below. */
const INK_BOX_SLACK_PX = 0.5

/** Shift a label away from a leader that meets its top or bottom, so the ink keeps the clearance. */
export function circularLeaderVerticalInkNudge(leaderDx: number, leaderDy: number) {
  const absX = Math.abs(leaderDx)
  const absY = Math.abs(leaderDy)
  const verticalProgress = absX > 0 ? Math.min(1, absY / absX) : absY > 0 ? 1 : 0
  const nudge = Math.max(0, CIRCULAR_LEADER_INK_CLEARANCE_PX - INK_BOX_SLACK_PX)
  if (verticalProgress === 0 || leaderDy === 0) return 0
  return Math.sign(leaderDy) * verticalProgress * nudge
}
