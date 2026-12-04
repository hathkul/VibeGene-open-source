/**
 * Weighted isotonic regression for ordered label positions.
 *
 * Minimizes sum_i weights[i] * (p[i] - targets[i])^2 subject to
 * p[i+1] - p[i] >= gaps[i], p[0] >= lower, and p[n-1] <= upper.
 * Prefix gaps reduce this to a non-decreasing fit, which pool-adjacent-violators
 * solves in linear time. Constant bounds commute with that monotone projection,
 * so clamping the fitted values is exact: only the first lower bound and the
 * last upper bound can bind.
 */
function isotonicPositions(
  targets: readonly number[],
  weights: readonly number[],
  gaps: readonly number[],
  lower: number,
  upper: number,
): number[] | null {
  const count = targets.length
  if (weights.length !== count || gaps.length !== count - 1) return null
  if (!Number.isFinite(lower) || !Number.isFinite(upper)) return null

  let gapSum = 0
  for (let index = 0; index < count; index += 1) {
    if (!Number.isFinite(targets[index]) || !Number.isFinite(weights[index]) || weights[index] <= 0) return null
    if (index < count - 1) {
      if (!Number.isFinite(gaps[index]) || gaps[index] < 0) return null
      gapSum += gaps[index]
    }
  }
  if (gapSum > upper - lower) return null
  if (count === 0) return []

  const prefix = new Array<number>(count)
  const shifted = new Array<number>(count)
  prefix[0] = 0
  shifted[0] = targets[0]
  for (let index = 1; index < count; index += 1) {
    prefix[index] = prefix[index - 1] + gaps[index - 1]
    shifted[index] = targets[index] - prefix[index]
  }

  const blocks: Array<{ start: number; end: number; weight: number; mean: number }> = []
  for (let index = 0; index < count; index += 1) {
    let start = index
    let weight = weights[index]
    let mean = shifted[index]
    while (blocks.length > 0 && blocks[blocks.length - 1].mean > mean) {
      const previous = blocks.pop()
      if (!previous) break
      const totalWeight = previous.weight + weight
      start = previous.start
      mean = (previous.mean * previous.weight + mean * weight) / totalWeight
      weight = totalWeight
    }
    blocks.push({ start, end: index + 1, weight, mean })
  }

  const ceiling = upper - prefix[count - 1]
  const positions = new Array<number>(count)
  for (const block of blocks) {
    const value = Math.min(ceiling, Math.max(lower, block.mean))
    for (let index = block.start; index < block.end; index += 1) {
      positions[index] = value + prefix[index]
    }
  }
  return positions
}

export { isotonicPositions }
