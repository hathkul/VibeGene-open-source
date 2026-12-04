import { describe, expect, it } from 'vitest'
import { isotonicPositions } from './circularIsotonicPositions'

function weightedCost(targets: readonly number[], weights: readonly number[], positions: readonly number[]) {
  let cost = 0
  for (let index = 0; index < targets.length; index += 1) {
    const delta = positions[index] - targets[index]
    cost += weights[index] * delta * delta
  }
  return cost
}

/** Forward pack that respects the same gaps and bounds, ignoring weights. */
function forwardGreedy(
  targets: readonly number[],
  gaps: readonly number[],
  lower: number,
  upper: number,
) {
  const count = targets.length
  const slackAfter = new Array<number>(count)
  slackAfter[count - 1] = 0
  for (let index = count - 2; index >= 0; index -= 1) {
    slackAfter[index] = slackAfter[index + 1] + gaps[index]
  }
  const positions = new Array<number>(count)
  for (let index = 0; index < count; index += 1) {
    const minimum = index === 0 ? lower : positions[index - 1] + gaps[index - 1]
    const maximum = upper - slackAfter[index]
    positions[index] = Math.min(Math.max(targets[index], minimum), maximum)
  }
  return positions
}

function randomUnit(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

describe('isotonicPositions', () => {
  it('returns an already feasible sequence unchanged', () => {
    expect(isotonicPositions([1, 2, 4], [1, 1, 2], [0.5, 1], 0, 10)).toEqual([1, 2, 4])
    expect(isotonicPositions([5], [1], [], 0, 10)).toEqual([5])
  })

  it('packs an equal-weight violating cluster tightly about its mean', () => {
    expect(isotonicPositions([8, 1, 3], [1, 1, 1], [0, 0], -50, 50)).toEqual([4, 4, 4])
    expect(isotonicPositions([10, 0], [1, 1], [4], -100, 100)).toEqual([3, 7])
  })

  it('pulls a merged block toward the heavier target', () => {
    expect(isotonicPositions([10, 0], [1, 3], [0], -100, 100)).toEqual([2.5, 2.5])
  })

  it('clamps the monotone fit to the lower and upper bounds', () => {
    expect(isotonicPositions([-4, 2], [1, 1], [0], 0, 10)).toEqual([0, 2])
    expect(isotonicPositions([1, 20], [1, 1], [0], 0, 10)).toEqual([1, 10])
    expect(isotonicPositions([100, 0, 0], [1, 1, 1], [0, 0], 0, 10)).toEqual([10, 10, 10])
    expect(isotonicPositions([-2], [1], [], 0, 10)).toEqual([0])
    expect(isotonicPositions([12], [1], [], 0, 10)).toEqual([10])
  })

  it('returns null when the gaps do not fit or the input is malformed', () => {
    expect(isotonicPositions([0, 0, 0], [1, 1, 1], [3, 3], 0, 5)).toBeNull()
    expect(isotonicPositions([0, 1], [1], [0], 0, 1)).toBeNull()
    expect(isotonicPositions([0, 1], [1, 0], [0], 0, 10)).toBeNull()
    expect(isotonicPositions([0, 1], [1, 1], [-0.1], 0, 10)).toBeNull()
    expect(isotonicPositions([0], [1], [], 2, 1)).toBeNull()
  })

  it('stays feasible and no worse than a forward greedy pack', () => {
    const random = randomUnit(20261126)
    for (let trial = 0; trial < 300; trial += 1) {
      const count = 1 + Math.floor(random() * 8)
      const targets: number[] = []
      const weights: number[] = []
      const gaps: number[] = []
      let gapSum = 0
      for (let index = 0; index < count; index += 1) {
        targets.push(random() * 100)
        weights.push(0.05 + random() * 5)
        if (index < count - 1) {
          const gap = random() * 4
          gaps.push(gap)
          gapSum += gap
        }
      }
      const lower = random() * 10
      const upper = lower + gapSum + random() * 30
      const positions = isotonicPositions(targets, weights, gaps, lower, upper)
      expect(positions, `trial ${trial}`).not.toBeNull()
      if (!positions) continue
      expect(positions[0]).toBeGreaterThanOrEqual(lower - 1e-9)
      expect(positions[count - 1]).toBeLessThanOrEqual(upper + 1e-9)
      for (let index = 0; index < count - 1; index += 1) {
        expect(positions[index + 1] - positions[index]).toBeGreaterThanOrEqual(gaps[index] - 1e-9)
      }
      const greedy = forwardGreedy(targets, gaps, lower, upper)
      const optimal = weightedCost(targets, weights, positions)
      const greedyCost = weightedCost(targets, weights, greedy)
      expect(optimal).toBeLessThanOrEqual(greedyCost + 1e-6 * (1 + greedyCost))
    }
  })
})
