import { describe, expect, it } from 'vitest'
import { conceptLeaderPaintEnd, conceptLeaderPoints, conceptLeaderTarget } from './conceptLeaderAttachment'

describe('concept label leader attachment', () => {
  const box = { left: 100, right: 160, top: 40, bottom: 60 }

  it.each([
    ['right', { x: 110, y: 50 }, { x: 50, y: 50 }, { x: 100, y: 50 }],
    ['left', { x: 150, y: 50 }, { x: 200, y: 50 }, { x: 160, y: 50 }],
    ['right', { x: 110, y: 50 }, { x: 110, y: 0 }, { x: 110, y: 40 }],
    ['left', { x: 150, y: 50 }, { x: 150, y: 100 }, { x: 150, y: 60 }],
  ] as const)('aims at the inset circle and ends on the box for the %s side', (side, target, elbow, expected) => {
    // Radius is half the height, so the circle center sits 10 px inside.
    expect(conceptLeaderTarget(box, side)).toEqual(target)
    const actual = conceptLeaderPaintEnd(box, elbow, side)
    expect(actual.x).toBeCloseTo(expected.x)
    expect(actual.y).toBeCloseTo(expected.y)
  })

  it('clips the radial stub when the elbow lands inside the label', () => {
    expect(conceptLeaderPoints({ x: 60, y: 50 }, { x: 110, y: 50 }, box, 'right'))
      .toBe('60,50 100,50')
    expect(conceptLeaderPoints({ x: 110, y: 50 }, { x: 120, y: 50 }, box, 'right')).toBe('')
  })

  it('keeps the connector collinear with the circle center for diagonal leaders', () => {
    const elbow = { x: 90, y: 5 }
    const target = conceptLeaderTarget(box, 'right')
    const end = conceptLeaderPaintEnd(box, elbow, 'right')
    expect(end.y).toBeCloseTo(box.top)
    expect((end.x - elbow.x) * (target.y - elbow.y))
      .toBeCloseTo((end.y - elbow.y) * (target.x - elbow.x))
  })
})
