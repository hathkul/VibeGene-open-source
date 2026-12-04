import { CIRCULAR_LEADER_INK_CLEARANCE_PX, CIRCULAR_POLE_GLYPH_CONTACT_ALLOWANCE_PX, circularLeaderVerticalInkNudge } from './conceptLeaderAttachment'
import { enzymeNamesFromLabel } from '../../domain/enzymeLabel'

export { CIRCULAR_LEADER_INK_CLEARANCE_PX, circularLeaderVerticalInkNudge }

export type MapCalloutKind = 'enzyme' | 'primer'
export const MAP_CALLOUT_LABEL_RUN_GAP = '\u00a0\u00a0\u00a0'

/** Circular enzyme labels keep a small allowance beyond measured glyph advance. */
export const CIRCULAR_ENZYME_LABEL_FAR_PADDING_PX = 3

export function enzymeCalloutMatchesHover(displayedLabel: string, hoveredName: string | null) {
  return hoveredName !== null && enzymeNamesFromLabel(displayedLabel).includes(hoveredName)
}

/**
 * Horizontal inset from the label's leader-facing edge to the glyph.
 * A side-on leader keeps the uniform clearance. A steeper leader keeps the
 * routed near inset, because its tip has already slid in along the top or bottom.
 */
export function circularLeaderFacingTextInset(nearInsetPx: number, leaderDx: number, leaderDy: number) {
  const near = Math.max(0, nearInsetPx)
  const sideGap = Math.min(CIRCULAR_LEADER_INK_CLEARANCE_PX, near)
  const absX = Math.abs(leaderDx)
  const absY = Math.abs(leaderDy)
  const poleProgress = absY > absX ? 1 - absX / absY : 0
  return sideGap + (near - sideGap) * poleProgress
}

/** Move label text outward from its leader endpoint by a visual clearance. */
export function mapCalloutTextOriginX(connectorX: number, anchor: 'start' | 'end' | 'middle', gapPx: number) {
  if (anchor === 'middle') return connectorX
  return connectorX + (anchor === 'start' ? 1 : -1) * Math.max(0, gapPx)
}

/** Keep a rounded badge's painted vertical edge on the leader endpoint. */
export function mapCalloutBadgeCornerRadius(top: number, bottom: number, connectorY: number, maximum = 6) {
  return Math.max(0, Math.min(maximum, connectorY - top, bottom - connectorY))
}

/** Inset only the painted badge; the router's box and leader endpoint stay unchanged. */
export function featureCalloutPaintBounds(top: number, bottom: number, fontSize: number) {
  const inset = Math.max(0, Math.min(3, (bottom - top - fontSize * 1.2) / 2))
  return { top: top + inset, bottom: bottom - inset }
}

/**
 * Move an enzyme-style feature leader from the ruler onto the feature's outer rim.
 * The routed elbow stays put, so the added segment stays on the existing radial stub.
 */
export function featureCalloutBodyJoin(
  center: { x: number; y: number },
  anchor: { x: number; y: number },
  elbow: { x: number; y: number },
  bodyRadius: number,
) {
  const dx = anchor.x - center.x
  const dy = anchor.y - center.y
  const length = Math.hypot(dx, dy) || 1
  const elbowRadius = Math.hypot(elbow.x - center.x, elbow.y - center.y)
  const radius = Math.min(Math.max(0, bodyRadius), Math.max(0, elbowRadius - 1))
  return {
    x: center.x + (dx / length) * radius,
    y: center.y + (dy / length) * radius,
  }
}

/**
 * Where a fixed feature badge meets its leader.
 *
 * The packer may leave the curve endpoint on a corner, or just outside the
 * badge. The tip follows the leader instead: a shallow line meets the side,
 * and a steep one slides in along the top or bottom. The badge does not move.
 */
export function featureCalloutPaintJoin(
  box: { left: number; right: number; top: number; bottom: number },
  elbow: { x: number; y: number },
  fontSize: number,
  nearInsetPx = 0,
) {
  const paint = featureCalloutPaintBounds(box.top, box.bottom, fontSize)
  const radius = Math.max(0, Math.min(6, (paint.bottom - paint.top) / 2, (box.right - box.left) / 2))
  const centerX = (box.left + box.right) / 2
  const centerY = (paint.top + paint.bottom) / 2
  const dx = centerX - elbow.x
  const dy = centerY - elbow.y
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  const verticalProgress = absX > 0 ? Math.min(1, absY / absX) : absY > 0 ? 1 : 0
  const poleProgress = absY > absX ? 1 - absX / absY : 0
  const half = (paint.bottom - paint.top) / 2
  const hitRightEdge = dx < 0
  const yShift = dy === 0 ? 0 : Math.sign(dy) * half * verticalProgress
  const sideY = Math.max(paint.top + radius, Math.min(paint.bottom - radius, centerY - yShift))
  const edgeAdvance = poleProgress * (Math.max(0, nearInsetPx) + CIRCULAR_POLE_GLYPH_CONTACT_ALLOWANCE_PX)
  const maxAdvance = Math.max(radius, (box.right - box.left) / 2 - radius)
  const advance = Math.max(radius, Math.min(maxAdvance, edgeAdvance))
  const inward = hitRightEdge ? -1 : 1
  const cornerX = hitRightEdge ? box.right : box.left
  return {
    ...paint,
    radius,
    x: poleProgress > 0 ? cornerX + inward * advance : cornerX,
    y: poleProgress > 0 ? (dy >= 0 ? paint.top : paint.bottom) : sideY,
  }
}

/** Coordinates sit on the outside edge of the label, away from its leader. */
export function mapCalloutLabelParts(label: string, kind: MapCalloutKind, anchor: string) {
  const match = kind === 'primer'
    ? label.match(/^(\([\d,]+\s*\.\.\s*[\d,]+\))\s+(.+)$/)
    : label.match(/^(.+?)\s+(\([\d,]+\))$/)
  if (!match) return { text: label, name: label, coordinate: '', coordinateFirst: false }
  const coordinate = kind === 'primer'
    ? match[1]!
    : `(${Number(match[2]!.slice(1, -1).replaceAll(',', '')).toLocaleString()})`
  const name = kind === 'primer' ? match[2]! : match[1]!
  const coordinateFirst = anchor === 'end'
  const gap = MAP_CALLOUT_LABEL_RUN_GAP
  return { name, coordinate, coordinateFirst, text: coordinateFirst ? `${coordinate}${gap}${name}` : `${name}${gap}${coordinate}` }
}

/** Conservative width: order and mixed font weights must never exceed the routed box. */
export function mapCalloutLabelWidth(label: string, kind: MapCalloutKind, measure: (text: string) => number) {
  return Math.max(measure(mapCalloutLabelParts(label, kind, 'start').text), measure(mapCalloutLabelParts(label, kind, 'end').text))
}

export function measureCircularEnzymeLabelWidth(
  label: string,
  font: string,
  italic: boolean,
  measureText: (text: string, font: string, fallbackPerChar: number) => number,
  fallbackPerChar = 6,
) {
  const { name, coordinate } = mapCalloutLabelParts(label, 'enzyme', 'start')
  const nameFont = italic ? `italic ${font}` : font
  const positionFont = nameFont.replace(/^(italic\s+)?\d+/, (_, italicPrefix = '') => `${italicPrefix}400`)
  const nameWidth = measureText(name, nameFont, fallbackPerChar)
  if (!coordinate) return nameWidth
  return nameWidth + measureText(MAP_CALLOUT_LABEL_RUN_GAP, nameFont, fallbackPerChar) +
    measureText(coordinate, positionFont, fallbackPerChar)
}
