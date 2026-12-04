import type { Box, EnzymeCallout, EnzymeCalloutLayoutInput, Point } from './mapLayout'
import { boxIntersectsFeatureRing, boxesOverlap, calloutBoxesOverlapWithConfiguredClearance, clampCircularVerticalLabelGapPx, COLLISION_GAP, hasNonAcuteBend, paddedBox, polarPoint, segmentEntersFeatureRing, segmentIntersectsBox, segmentsStrictlyCross } from './mapLayout'
import { CIRCULAR_BACKBONE_HALF_WIDTH_PX, circularMapAngle } from './circularMapGeometry'
import { circularLeaderWeights, leaderDeviationBendCost, leaderDeviationBendPenalty } from './circularLeaderQuality'
import type { ConceptLayoutInput, CurveHalfWidths, Item, PolarShoulders, PoleHeights } from './circularConceptTypes'

const STUB = 15.5 * 1.2
export const POLE_GAP = 13
export const VIEW_PADDING = 1
export const BACKBONE_OUTSET = CIRCULAR_BACKBONE_HALF_WIDTH_PX + 2
const PACK_MAX_STEPS = 720
export const PACK_ANGLE_STEP = Math.PI / PACK_MAX_STEPS
const poleFor = (y: number): keyof PoleHeights => y < 0 ? 'upper' : 'lower'
const poleHeight = (heights: PoleHeights, y: number) => heights[poleFor(y)]
const curveY = (center: Point, heights: PoleHeights, angle: number) => {
  const sine = Math.sin(angle)
  return center.y + sine * poleHeight(heights, sine)
}
const curveSine = (center: Point, heights: PoleHeights, y: number) =>
  Math.max(-1, Math.min(1, (y - center.y) / poleHeight(heights, y - center.y)))
export function radialStub() { return STUB }

export function curveXOffset(axis: number, sine: number, cosine: number, shoulders?: PolarShoulders) {
  // Peak inset occurs at sin²(angle) = 2/5. The equator and pole tips stay fixed.
  const inset = sine < 0 ? shoulders?.upper : shoulders?.lower
  if (!inset) return axis * cosine
  const weight = sine * sine * cosine * cosine * cosine / (0.4 * 0.6 ** 1.5)
  return axis * cosine - inset * weight
}

export function labelEndpoint(item: Item, center: Point, axis: number | CurveHalfWidths, shoulders?: PolarShoulders): Point {
  const cosine = Math.cos(item.angle)
  const halfWidth = typeof axis === 'number' ? axis : axis[item.side]
  const x = shoulders ? curveXOffset(halfWidth, Math.sin(item.angle), cosine, shoulders) : halfWidth * cosine
  return { x: center.x + x, y: item.y }
}

export function labelBox(item: Item, endpoint: Point, side = item.side): Box {
  const left = side === 'right' ? endpoint.x : endpoint.x - item.width
  return { left, right: left + item.width, top: endpoint.y - item.height / 2, bottom: endpoint.y + item.height / 2 }
}

export function labelBoxFitsWidth(box: Box, width: number) {
  return box.left >= VIEW_PADDING - 1e-6 && box.right <= width - VIEW_PADDING + 1e-6
}

export function countOverlaps(items: Item[], center: Point, axis: number) {
  const boxes = items.map((item) => labelBox(item, labelEndpoint(item, center, axis)))
  let count = 0
  for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
    if (boxesOverlap(boxes[i]!, boxes[j]!)) count += 1
  }
  return count
}

export function centerOf(input: EnzymeCalloutLayoutInput): Point {
  return { x: input.centerX ?? input.center, y: input.centerY ?? input.center }
}

export function inputItems(input: EnzymeCalloutLayoutInput, center: Point, halfHeight: number): Item[] {
  return input.sites.map((site, index) => {
    const label = input.labelForSite?.(site) ?? `${site.enzyme.name} (${site.start + 1})`
    const height = input.textHeightForSite?.(site) ?? input.textHeight ?? 12
    const width = (input.labelWidthForSite?.(site, label) ?? label.length * (input.textWidthForSite?.(site) ?? input.textWidth ?? 6)) +
      (input.labelPaddingForSite?.(site) ?? input.labelPadding ?? 6)
    const angle = circularMapAngle(site.start, input.sequenceLength, input.topology)
    return {
      site, index, label, width, height,
      side: Math.cos(angle) < 0 ? 'left' as const : 'right' as const,
      angle,
      siteAngle: angle,
      idealY: center.y + Math.sin(angle) * halfHeight,
      y: center.y + Math.sin(angle) * halfHeight,
    }
  })
}

export function packRowsOnCurve(ordered: Item[], center: Point, poleHeights: PoleHeights, axis: number | CurveHalfWidths, width: number,
  top: number, bottom: number, bendAllowed?: (item: Item) => boolean, shoulders?: PolarShoulders, labelGap = 0) {
  const packed: Item[] = []
  for (const side of ['left', 'right'] as const) {
    const rows = ordered.filter((item) => item.side === side).toSorted((a, b) =>
      a.y - b.y || (side === 'right' ? a.index - b.index : b.index - a.index))
    let stackHeight = 0
    const groups: Array<{ sum: number; count: number }> = []
    const offsets = rows.map((item) => {
      const offset = stackHeight + item.height / 2
      stackHeight += item.height + labelGap + 1e-6
      groups.push({ sum: item.y - offset, count: 1 })
      // After subtracting stacked heights, adjacent row origins must be
      // nondecreasing. Merge out-of-order blocks at their mean origin.
      while (groups.length > 1) {
        const previous = groups[groups.length - 2]!
        const current = groups.at(-1)!
        if (previous.sum / previous.count <= current.sum / current.count) break
        previous.sum += current.sum
        previous.count += current.count
        groups.pop()
      }
      return offset
    })
    if (stackHeight > bottom - top) return null

    let index = 0
    for (const group of groups) {
      const origin = Math.max(top, Math.min(bottom - stackHeight, group.sum / group.count))
      for (let row = 0; row < group.count; row += 1, index += 1) {
        const item = rows[index]!
        const y = origin + offsets[index]!
        const rightAngle = Math.asin(curveSine(center, poleHeights, y))
        const candidate = { ...item, y, angle: side === 'left' ? Math.PI - rightAngle : rightAngle }
        if (!labelBoxFitsWidth(labelBox(candidate, labelEndpoint(candidate, center, axis, shoulders)), width) ||
            (bendAllowed && !bendAllowed(candidate))) return null
        packed.push(candidate)
      }
    }
  }
  return followsCyclicOrder(ordered.map((item) => item.index), packed)
    ? packed.toSorted((a, b) => a.index - b.index)
    : null
}

export function packOnCurve(items: Item[], poleTop: number, poleBottom: number, center: Point, poleHeights: PoleHeights, axis: number | CurveHalfWidths, viewWidth: number, viewHeight: number, strategy: 'local' | 'middleOut' | 'localMiddleOut', bendAllowed?: (item: Item) => boolean, shoulders?: PolarShoulders, labelGap?: number) {
  const overlaps = labelGap === undefined ? boxesOverlap : (a: Box, b: Box) => calloutBoxesOverlapWithConfiguredClearance(a, b, labelGap)
  const placed = items.map((item) => ({ ...item }))
  const limits = new Map(placed.map((item) => [item.index, {
    min: Math.max(poleTop, VIEW_PADDING + item.height / 2),
    max: Math.min(poleBottom, viewHeight - VIEW_PADDING - item.height / 2),
  }]))
  const rectangles = new Map<number, Box>()
  const radialAngles = new Map(placed.map((item) => [item.index, item.angle]))
  const setAngle = (item: Item, angle: number) => {
    rectangles.delete(item.index)
    item.angle = angle
    item.side = Math.cos(angle) < 0 ? 'left' : 'right'
    item.y = curveY(center, poleHeights, angle)
  }
  const rect = (item: Item): Box => {
    const cached = rectangles.get(item.index)
    if (cached) return cached
    const box = labelBox(item, labelEndpoint(item, center, axis, shoulders))
    rectangles.set(item.index, box)
    return box
  }
  // Build a clockwise packing first and record the clusters that had to move.
  const turn = Math.PI * 2
  const sorted = placed.toSorted((a, b) => a.angle - b.angle || a.index - b.index)
  // Cut the circular order at its largest empty arc, so a cluster spanning the
  // sequence origin is packed as one cluster instead of colliding with itself.
  let cut = 0
  let largestGap = -Infinity
  for (let index = 0; index < sorted.length; index += 1) {
    const next = (index + 1) % sorted.length
    const gap = sorted[next]!.angle + (next === 0 ? turn : 0) - sorted[index]!.angle
    if (gap > largestGap) {
      largestGap = gap
      cut = next
    }
  }
  const ordered = [...sorted.slice(cut), ...sorted.slice(0, cut)]
  for (let index = 0; index < ordered.length; index += 1) {
    const item = ordered[index]!
    if (index > 0 && item.angle < ordered[index - 1]!.angle) {
      setAngle(item, item.angle + turn)
      radialAngles.set(item.index, item.angle)
    }
  }
  const isAllowed = (item: Item) => {
    const y = item.y, limit = limits.get(item.index)!
    return y >= limit.min - 1e-6 && y <= limit.max + 1e-6 && labelBoxFitsWidth(rect(item), viewWidth) && (bendAllowed?.(item) ?? true)
  }
  const closesInOrder = () => ordered.length < 2 ||
    (ordered.at(-1)!.angle < ordered[0]!.angle + turn - 1e-9 &&
      ordered.every((item, index) => index === 0 || ordered[index - 1]!.angle <= item.angle))
  const groups: Array<[number, number]> = []
  let blockedIndex: number | undefined
  let failedClockwise = false
  for (let i = 0; i < ordered.length; i += 1) {
    const item = ordered[i]!
    const ideal = item.angle
    const firstCandidate = i ? Math.max(ideal, ordered[i - 1]!.angle) : ideal
    const endOfTurn = ordered[0]!.angle + turn
    let groupStart = i - 1
    let seated = false
    for (let step = 0; firstCandidate + step * PACK_ANGLE_STEP < endOfTurn - 1e-9; step += 1) {
      setAngle(item, firstCandidate + step * PACK_ANGLE_STEP)
      if (!isAllowed(item)) continue
      const box = rect(item)
      let conflict = 0
      while (conflict < i && !overlaps(box, rect(ordered[conflict]!))) conflict += 1
      if (conflict === i) {
        seated = true
        break
      }
      groupStart = Math.min(groupStart, conflict)
    }
    if (!seated) {
      blockedIndex = item.index
      // Discard the incomplete packing. Later labels and the middle-out
      // candidate must never inherit a rejected angle or box.
      ordered.forEach((label) => setAngle(label, radialAngles.get(label.index)!))
      groups.length = 0
      groups.push([0, ordered.length - 1])
      failedClockwise = true
      break
    }
    if (item.angle > ideal + 1e-9 && i > 0) {
      for (let last = groups.at(-1); last && last[1] >= groupStart; last = groups.at(-1)) {
        groupStart = Math.min(groupStart, last[0])
        groups.pop()
      }
      groups.push([groupStart, i])
    }
  }
  // Center the total fan around its radial start to reduce the worst angular
  // deviation without changing any pairwise clearances.
  const recenter = (group: Item[]) => {
    const offsets = group.map((item) => item.angle - radialAngles.get(item.index)!)
    const shift = -((Math.min(...offsets) + Math.max(...offsets)) / 2)
    group.forEach((item) => setAngle(item, item.angle + shift))
    if (!closesInOrder() || !placed.every(isAllowed) || placed.some((item, i) => placed.slice(i + 1).some((other) => overlaps(rect(item), rect(other))))) {
      group.forEach((item) => setAngle(item, item.angle - shift))
    }
  }
  if (!failedClockwise) {
    if (strategy === 'middleOut') recenter(placed)
    else groups.forEach(([first, last]) => recenter(ordered.slice(first, last + 1)))
  }

  const localBaseline = strategy === 'localMiddleOut' && groups.length && !failedClockwise
    ? { items: placed.map((item) => ({ ...item })).toSorted((a, b) => a.index - b.index), failed: false }
    : undefined
  let balanced = false
  const repackFromMiddle = (first: number, last: number) => {
    const group = ordered.slice(first, last + 1)
    const previousAngles = group.map((item) => item.angle)
    const targets = group.map((item) => radialAngles.get(item.index)!)
    const cost = (positions: number[]) => {
      let total = 0
      let worst = 0
      for (const [index, angle] of positions.entries()) {
        const movement = Math.abs(angle - targets[index]!)
        total += movement
        worst = Math.max(worst, movement)
      }
      return { total, worst }
    }
    const before = cost(previousAngles)
    const blockers = [...ordered.slice(0, first), ...ordered.slice(last + 1)].map(rect)
    const seam = (radialAngles.get(ordered[0]!.index)! + radialAngles.get(ordered.at(-1)!.index)! - turn) / 2
    const minimum = first > 0 ? ordered[first - 1]!.angle : last + 1 < ordered.length ? ordered.at(-1)!.angle - turn : seam
    const maximum = last + 1 < ordered.length ? ordered[last + 1]!.angle : first > 0 ? ordered[0]!.angle + turn : seam + turn
    const middle = Math.floor((group.length - 1) / 2)
    const place = (index: number, target: number, direction: -1 | 0 | 1) => {
      const item = group[index]!
      const angle = Math.max(minimum, Math.min(maximum, target))
      for (let step = 0; step <= (direction === 0 ? 0 : PACK_MAX_STEPS); step += 1) {
        const candidate = angle + direction * step * PACK_ANGLE_STEP
        if (candidate < minimum || candidate > maximum) break
        setAngle(item, candidate)
        if (!isAllowed(item)) continue
        const box = rect(item)
        if (blockers.some((other) => overlaps(other, box))) continue
        blockers.push(box)
        return true
      }
      return false
    }
    // Pack each arm away from the median label. The angular bounds come from
    // neighboring labels, so either arm can continue across a pole.
    let fits = place(middle, targets[middle]!, 0)
    for (let offset = 1; fits && (middle - offset >= 0 || middle + offset < group.length); offset += 1) {
      const left = middle - offset
      const right = middle + offset
      if (left >= 0) fits = place(left, Math.min(targets[left]!, group[left + 1]!.angle), -1)
      if (fits && right < group.length) fits = place(right, Math.max(targets[right]!, group[right - 1]!.angle), 1)
    }
    const after = cost(group.map((item) => item.angle))
    // Cluster size is fixed, so the sum and mean rank candidates identically.
    const improves = after.total < before.total - 1e-9 ||
      (Math.abs(after.total - before.total) <= 1e-9 && after.worst < before.worst - 1e-9)
    if (fits && closesInOrder() && (failedClockwise || improves)) {
      balanced = true
    } else {
      group.forEach((item, index) => setAngle(item, previousAngles[index]!))
    }
  }
  if (strategy !== 'local') {
    const expanded: Array<[number, number]> = []
    for (const [start, end] of groups) {
      // Clockwise packing can miss neighbors on the other side of a fan.
      // Include labels inside the arc the clockwise fan would sweep when centered.
      let reach = 0
      for (let index = start; index <= end; index += 1) {
        const item = ordered[index]!
        reach = Math.max(reach, Math.abs(item.angle - radialAngles.get(item.index)!))
      }
      const lower = radialAngles.get(ordered[start]!.index)! - reach / 2
      const upper = radialAngles.get(ordered[end]!.index)! + reach / 2
      let first = start
      let last = end
      while (first > 0 && radialAngles.get(ordered[first - 1]!.index)! >= lower) first -= 1
      while (last + 1 < ordered.length && radialAngles.get(ordered[last + 1]!.index)! <= upper) last += 1
      for (let previous = expanded.at(-1); previous && previous[1] >= first; previous = expanded.at(-1)) {
        first = Math.min(first, previous[0])
        last = Math.max(last, previous[1])
        expanded.pop()
      }
      expanded.push([first, last])
    }
    expanded.forEach(([first, last]) => repackFromMiddle(first, last))
  }

  if (failedClockwise && !balanced) {
    const rows = packRowsOnCurve(ordered, center, poleHeights, axis, viewWidth,
      Math.max(poleTop, VIEW_PADDING), Math.min(poleBottom, viewHeight - VIEW_PADDING), bendAllowed, shoulders, labelGap)
    if (rows) return { items: rows, failed: false }
    return { items: items.toSorted((a, b) => a.index - b.index), failed: true, blockedIndex }
  }

  let failed = false
  for (let i = 0; i < placed.length; i += 1) for (let j = i + 1; j < placed.length; j += 1) if (overlaps(rect(placed[i]!), rect(placed[j]!))) failed = true
  return { items: placed.toSorted((a, b) => a.index - b.index), failed, baseline: balanced ? localBaseline : undefined }
}

export function conflicts(a: EnzymeCallout, b: EnzymeCallout, center: Point, ringRadius: number, contact: number, labelGap?: number) {
  if (labelGap === undefined ? boxesOverlap(a.box, b.box) : calloutBoxesOverlapWithConfiguredClearance(a.box, b.box, labelGap)) return true
  const boxA = labelGap === undefined ? a.box : paddedBox(a.box)
  const boxB = labelGap === undefined ? b.box : paddedBox(b.box)
  if (a.segments.some(([start, end]) => segmentIntersectsBox(start, end, boxB))) return true
  if (b.segments.some(([start, end]) => segmentIntersectsBox(start, end, boxA))) return true
  if (a.segments.some((left) => b.segments.some((right) => segmentsStrictlyCross(left[0], left[1], right[0], right[1])))) return true
  if ((a.segments[1] && segmentEntersFeatureRing(a.segments[1], center, ringRadius + contact)) ||
      (b.segments[1] && segmentEntersFeatureRing(b.segments[1], center, ringRadius + contact))) return true
  return false
}

export function tryAxis(input: ConceptLayoutInput, center: Point, axis: number | CurveHalfWidths, ringRadius: number, packed: { items: Item[]; failed: boolean }, ringCenter: Point = center, shoulders?: PolarShoulders) {
  const width = input.mapWidth ?? input.mapSize
  const height = input.mapHeight ?? input.mapSize
  const contact = input.rulerContactOffset ?? 3
  const protectedContact = contact + (input.overflowLabelGap === undefined ? 0 : COLLISION_GAP)
  const stub = radialStub()
  const placements = packed.items.map((item) => {
    const endpoint = labelEndpoint(item, center, axis, shoulders)
    return { item, box: labelBox(item, endpoint), endpoint }
  })
  const clearance = closestLabelDistance(input, ringCenter, placements)
  const ringToLabelGapPx = Number.isFinite(clearance) ? clearance - ringRadius : null
  const violations = new Set<string>()
  const noteViolation = (label: string) => { violations.add(label) }
  if (packed.failed) noteViolation('no valid label placement found during packing')
  if (ringRadius <= 0) noteViolation('ring radius reached zero')
  if (ringRadius > viewportRadiusCap(input, ringCenter) + 1e-6) noteViolation('ring to viewport gap below minimum')
  if (ringToLabelGapPx !== null && ringToLabelGapPx + 1e-6 < minimumGap(input)) noteViolation('ring to label gap below minimum')
  const callouts: EnzymeCallout[] = []
  let blockedIndex: number | undefined
  const placed = [...(input.initialPlaced ?? [])]
  for (const { item, box, endpoint } of placements) {
    const anchor = polarPoint(item.site.start, input.sequenceLength, ringCenter.x, ringCenter.y, ringRadius, contact, input.topology)
    const elbow = polarPoint(item.site.start, input.sequenceLength, ringCenter.x, ringCenter.y, ringRadius, contact + stub, input.topology)
    const callout: EnzymeCallout = {
      site: item.site, index: item.index, label: item.label,
      anchor, elbow, connectorEnd: endpoint,
      x: endpoint.x, y: endpoint.y + item.height / 2 - 3,
      textAnchor: item.side === 'right' ? 'start' : 'end',
      box,
      segments: [[anchor, elbow], [elbow, endpoint]],
    }
    const inBounds = labelBoxFitsWidth(box, width) && box.top >= VIEW_PADDING && box.bottom <= height - VIEW_PADDING
    const safeRing = !boxIntersectsFeatureRing(box, ringCenter, ringRadius + protectedContact)
    const safeBend = hasNonAcuteBend(anchor, elbow, endpoint, input.leaderMinInteriorDegrees ?? 90)
    const safeLeader = !segmentEntersFeatureRing(callout.segments[1], ringCenter, ringRadius + protectedContact)
    const hasConflict = placed.some((other) => conflicts(callout, other, ringCenter, ringRadius, protectedContact, input.overflowLabelGap))
    if (!inBounds || !safeRing || !safeBend || !safeLeader || hasConflict) blockedIndex ??= item.index
    if (!inBounds) noteViolation('label outside map bounds')
    if (!safeRing) noteViolation('label intersects the protected ring')
    if (!safeBend) noteViolation('leader inside bend below configured minimum')
    if (!safeLeader) noteViolation('leader enters the protected ring')
    if (hasConflict) noteViolation('leader or label collision')
    callouts.push(callout)
    placed.push(callout)
  }
  const halfWidths = typeof axis === 'number' ? undefined : axis
  return { callouts, axis: typeof axis === 'number' ? axis : (axis.left + axis.right) / 2,
    halfWidths, ringRadius, failed: violations.size > 0, blockedIndex, violations: [...violations], ringToLabelGapPx }
}

export function minimumGap(input: EnzymeCalloutLayoutInput) {
  const value = input.conceptMinRingGapPx
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : POLE_GAP
}

export function distanceToLabelBox(center: Point, box: Box) {
  return Math.hypot(
    Math.max(0, box.left - center.x, center.x - box.right),
    Math.max(0, box.top - center.y, center.y - box.bottom),
  )
}

export function closestLabelDistance(input: EnzymeCalloutLayoutInput, center: Point, labels: readonly { box: Box }[]) {
  let closest = Infinity
  for (const { box } of labels) closest = Math.min(closest, distanceToLabelBox(center, box))
  for (const { box } of input.initialPlaced ?? []) closest = Math.min(closest, distanceToLabelBox(center, box))
  return closest
}

export function viewportRadiusCap(input: EnzymeCalloutLayoutInput, center: Point) {
  const width = input.mapWidth ?? input.mapSize
  const height = input.mapHeight ?? input.mapSize
  const edgeInset = Math.max(minimumGap(input), BACKBONE_OUTSET)
  return Math.min(center.x, width - center.x, center.y, height - center.y) - edgeInset
}

export function ringCapAtAxis(input: EnzymeCalloutLayoutInput, items: Item[], curveCenter: Point, axis: number, ringCenter: Point) {
  const ceiling = input.conceptRingRadiusCeiling ?? input.radius
  const contact = input.rulerContactOffset ?? 3
  const stub = radialStub()
  const minInteriorRadians = (input.leaderMinInteriorDegrees ?? 90) * Math.PI / 180
  const bendProjectionFactor = -Math.cos(minInteriorRadians) /
    Math.max(1e-9, Math.sqrt(1 - Math.cos(minInteriorRadians) ** 2))
  let rawRadius = Math.min(ceiling, viewportRadiusCap(input, ringCenter),
    closestLabelDistance(input, ringCenter, []) - minimumGap(input))
  const gap = minimumGap(input)
  for (const item of items) {
    const endpoint = labelEndpoint(item, curveCenter, axis)
    const siteAngle = circularMapAngle(item.site.start, input.sequenceLength, input.topology)
    const direction = { x: Math.cos(siteAngle), y: Math.sin(siteAngle) }
    const projection = (endpoint.x - ringCenter.x) * direction.x + (endpoint.y - ringCenter.y) * direction.y
    const tangentProjection = (endpoint.x - ringCenter.x) * -direction.y + (endpoint.y - ringCenter.y) * direction.x
    const bendCap = projection - contact - stub - bendProjectionFactor * Math.abs(tangentProjection)
    const labelCap = distanceToLabelBox(ringCenter, labelBox(item, endpoint)) - gap
    rawRadius = Math.min(rawRadius, bendCap, labelCap)
  }
  return rawRadius
}

export function optimizeRingCenter(input: EnzymeCalloutLayoutInput, items: Item[], center: Point, halfHeight: number, axis: number) {
  let best = { ...center }
  const value = (point: Point) => ringCapAtAxis(input, items, center, axis, point)
  let bestRadius = value(best)
  let step = Math.max(axis, halfHeight) / 2
  // Pattern search has deterministic bounds and preserves the original center
  // on ties. Use the unclamped objective to escape infeasible zero-radius starts.
  while (step > 0.002) {
    let improved = false
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const candidate = { x: best.x + dx! * step, y: best.y + dy! * step }
      const radius = value(candidate)
      if (radius > bestRadius + 1e-9) { best = candidate; bestRadius = radius; improved = true }
    }
    if (!improved) step /= 2
  }
  return best
}

// Intersect each site's outward ray from the chosen ring center with the
// fixed curve. The enclosing ellipse gives a bracket for the inset profile.
export function radialItemsOnCurve(items: Item[], center: Point, poleHeights: PoleHeights, axis: number, ringCenter: Point, shoulders?: PolarShoulders): Item[] | null {
  if (axis <= 0) return null
  const x = (ringCenter.x - center.x) / axis
  const y = ringCenter.y - center.y
  const symmetric = poleHeights.upper === poleHeights.lower
  const halves = symmetric ? [poleHeights.upper] : [poleHeights.upper, poleHeights.lower]
  const insideProfile = (normalizedX: number, verticalOffset: number) => {
    const sine = verticalOffset / poleHeight(poleHeights, verticalOffset)
    return Math.abs(sine) <= 1 && Math.abs(normalizedX * axis) <=
      curveXOffset(axis, sine, Math.sqrt(Math.max(0, 1 - sine ** 2)), shoulders)
  }
  if (shoulders && !insideProfile(x, y)) return null
  const projected: Item[] = []
  for (const item of items) {
    const dx = Math.cos(item.siteAngle) / axis
    const dy = Math.sin(item.siteAngle)
    let t = -Infinity
    for (const [index, halfHeight] of halves.entries()) {
      const sy = y / halfHeight, vy = dy / halfHeight
      const dot = x * dx + sy * vy
      const directionSquared = dx * dx + vy * vy
      const discriminant = dot * dot - directionSquared * (x * x + sy * sy - 1)
      if (discriminant < 0) continue
      const hit = (Math.sqrt(discriminant) - dot) / directionSquared
      if (symmetric || (y + hit * dy) * (index === 0 ? -1 : 1) >= -1e-6) t = Math.max(t, hit)
    }
    if (t < 0) return null
    if (shoulders) {
      let lower = 0
      for (let step = 0; step < 20; step += 1) {
        const middle = (lower + t) / 2
        if (insideProfile(x + middle * dx, y + middle * dy)) lower = middle
        else t = middle
      }
    }
    const verticalOffset = y + t * dy
    const sine = verticalOffset / poleHeight(poleHeights, verticalOffset)
    const horizontal = x + t * dx
    let angle = Math.atan2(sine, horizontal)
    if (shoulders) {
      const rightAngle = Math.asin(Math.max(-1, Math.min(1, sine)))
      angle = horizontal < 0 ? Math.PI - rightAngle : rightAngle
    }
    projected.push({ ...item, angle, side: Math.cos(angle) < 0 ? 'left' : 'right', y: curveY(center, poleHeights, angle) })
  }
  return projected
}

export function followsCyclicOrder(order: readonly number[], items: readonly Item[]) {
  if (order.length <= 2) return true
  const angles = new Map(items.map((item) => [item.index, item.angle]))
  const turn = 2 * Math.PI
  return order.reduce((winding, index, i) => {
    const next = order[(i + 1) % order.length]!
    return winding + ((angles.get(next)! - angles.get(index)!) % turn + turn) % turn
  }, 0) <= turn + 1e-6
}

export function packForShiftedRadius(input: ConceptLayoutInput, radial: Item[], center: Point, poleHeights: PoleHeights, axis: number, ringCenter: Point, radius: number, height: number, directionSign: 1 | -1) {
  const interior = input.leaderMinInteriorDegrees ?? 90
  const allowedTurn = (180 - interior) * Math.PI / 180
  const contact = input.rulerContactOffset ?? 3
  const elbowRadius = radius + contact + radialStub()
  const rays = radial.map((item) => {
    const direction = circularMapAngle(item.site.start, input.sequenceLength, input.topology)
    const elbow = { x: ringCenter.x + elbowRadius * Math.cos(direction), y: ringCenter.y + elbowRadius * Math.sin(direction) }
    const anchor = { x: elbow.x - radialStub() * Math.cos(direction), y: elbow.y - radialStub() * Math.sin(direction) }
    return { direction, anchor, elbow }
  })
  const pointAt = (angle: number) => ({ x: center.x + axis * Math.cos(angle), y: curveY(center, poleHeights, angle) })
  const gap = minimumGap(input)
  const symmetric = poleHeights.upper === poleHeights.lower
  const halves = symmetric ? [poleHeights.upper] : [poleHeights.upper, poleHeights.lower]
  const allows = (item: Item, angle: number) => {
    const { anchor, elbow } = rays[item.index]!
    const endpoint = pointAt(angle)
    const box = labelBox(item, endpoint, Math.cos(angle) < 0 ? 'left' : 'right')
    return distanceToLabelBox(ringCenter, box) >= radius + gap - 1e-6 &&
      hasNonAcuteBend(anchor, elbow, endpoint, interior)
  }
  const seed: Item[] = []
  for (const item of radial) {
    if (allows(item, item.angle)) {
      seed.push(item)
      continue
    }
    const { direction, elbow } = rays[item.index]!
    // Find how far the label may slide before it leaves the bend cone.
    const boundaries = halves.flatMap((halfHeight, index) => {
      const edges = [direction - allowedTurn, direction + allowedTurn].flatMap((edge) => {
        const nx = -Math.sin(edge), ny = Math.cos(edge)
        const phase = Math.atan2(halfHeight * ny, axis * nx)
        const projection = (nx * (elbow.x - center.x) + ny * (elbow.y - center.y)) / Math.hypot(axis * nx, halfHeight * ny)
        if (Math.abs(projection) > 1 + 1e-9) return []
        const spread = Math.acos(Math.max(-1, Math.min(1, projection)))
        return [phase - spread, phase + spread]
      })
      // If the elbow is outside, include the tangent rays.
      const elbowX = (elbow.x - center.x) / axis, elbowY = (elbow.y - center.y) / halfHeight
      const elbowDistance = Math.hypot(elbowX, elbowY)
      if (elbowDistance > 1) {
        const phase = Math.atan2(elbowY, elbowX), spread = Math.acos(1 / elbowDistance)
        edges.push(phase - spread, phase + spread)
      }
      return symmetric ? edges : edges.filter((angle) => Math.sin(angle) * (index === 0 ? -1 : 1) >= -1e-9)
    })
    const turn = (angle: number) => {
      const point = pointAt(angle)
      const delta = Math.atan2(point.y - elbow.y, point.x - elbow.x) - direction
      return Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)))
    }
    const distance = (angle: number) => Math.abs(Math.atan2(Math.sin(angle - item.angle), Math.cos(angle - item.angle)))
    let angle: number | undefined = boundaries.filter((candidate) => allows(item, candidate))
      .sort((a, b) => turn(a) - turn(b) || distance(a) - distance(b))[0]
    // A box can touch the clearance circle away from either bend-cone edge.
    if (angle === undefined && hasNonAcuteBend(rays[item.index]!.anchor, elbow, pointAt(item.angle), interior)) {
      for (let degrees = 1; degrees <= 180 && angle === undefined; degrees += 1) {
        const offset = degrees * Math.PI / 180
        angle = [item.angle - offset, item.angle + offset].find((candidate) => allows(item, candidate))
      }
    }
    if (angle === undefined) return null
    seed.push({ ...item, angle, side: Math.cos(angle) < 0 ? 'left' : 'right', y: curveY(center, poleHeights, angle) })
  }
  const reflect = (item: Item): Item => ({ ...item, angle: -item.angle, y: height - item.y })
  const packingCenter = directionSign === 1 ? center : { x: center.x, y: height - center.y }
  const packingHeights = directionSign === 1 ? poleHeights : { upper: poleHeights.lower, lower: poleHeights.upper }
  const packing = packOnCurve(directionSign === 1 ? seed : seed.map(reflect),
    packingCenter.y - packingHeights.upper, packingCenter.y + packingHeights.lower,
    packingCenter, packingHeights, axis, input.mapWidth ?? input.mapSize, height, 'local',
    (item) => allows(item, directionSign * item.angle), undefined, input.overflowLabelGap)
  if (directionSign === -1) packing.items = packing.items.map(reflect)
  const order = radial.toSorted((a, b) => a.angle - b.angle || a.index - b.index).map((item) => item.index)
  return !packing.failed && followsCyclicOrder(order, packing.items) ? packing : null
}

export function leaderTurn({ anchor, elbow, connectorEnd }: EnzymeCallout) {
  const ax = elbow.x - anchor.x, ay = elbow.y - anchor.y
  const bx = connectorEnd.x - elbow.x, by = connectorEnd.y - elbow.y
  return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * 180 / Math.PI
}

export function leaderLength({ anchor, elbow, connectorEnd }: EnzymeCallout) {
  return Math.hypot(elbow.x - anchor.x, elbow.y - anchor.y) +
    Math.hypot(connectorEnd.x - elbow.x, connectorEnd.y - elbow.y)
}

export function leaderLayoutScore(callouts: readonly EnzymeCallout[], shortSide: number, poleGap: number) {
  const weights = circularLeaderWeights(poleGap)
  const deviations = callouts.map(leaderTurn)
  const lengths = callouts.map(leaderLength)
  const meanLength = lengths.reduce((sum, length) => sum + length, 0) / Math.max(1, lengths.length)
  const sortedLengths = lengths.toSorted((a, b) => a - b)
  const medianLength = sortedLengths[Math.floor(sortedLengths.length / 2)] ?? 0
  const worst = Math.max(0, ...deviations)
  return weights.length * (meanLength + 0.15 * medianLength) / Math.max(1, shortSide) +
    weights.bend * (leaderDeviationBendCost(deviations) + 0.1 * leaderDeviationBendPenalty(worst)) +
    0.002 * deviations.reduce((sum, angle) => sum + (angle / 30) ** 2, 0) / Math.max(1, deviations.length)
}

export function balanceFans(input: ConceptLayoutInput, items: Item[], center: Point, poleHeights: PoleHeights,
  ringCenter: Point, result: ReturnType<typeof tryAxis>, shoulders?: PolarShoulders) {
  if (result.failed || result.callouts.length < 2) return result
  const { axis, ringRadius } = result
  const radial = radialItemsOnCurve(items, center, poleHeights, axis, ringCenter, shoulders)
  if (!radial) return result
  const targets = new Map(radial.map((item) => [item.index, item.y]))
  const callouts = [...result.callouts]
  const indices = new Map(callouts.map((callout, index) => [callout.index, index]))
  const width = input.mapWidth ?? input.mapSize
  const height = input.mapHeight ?? input.mapSize
  const contact = input.rulerContactOffset ?? 3
  const minimumInterior = input.leaderMinInteriorDegrees ?? 90
  const gap = minimumGap(input)
  const balance = input.conceptBendBalance ?? 'average'
  const rowGap = Math.max(0, input.overflowLabelGap ?? 0) + 1e-6
  const repairGap = clampCircularVerticalLabelGapPx(input.circularVerticalLabelGapPx)
  const fitGap = (poleHeights.upper + poleHeights.lower) / 2 * PACK_ANGLE_STEP + rowGap
  const topPole = center.y - poleHeights.upper, bottomPole = center.y + poleHeights.lower
  const median = (sorted: number[]) =>
    (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2
  const bendScore = (group: EnzymeCallout[]) => {
    const turns = group.map(leaderTurn)
    const average = turns.reduce((sum, turn) => sum + turn, 0) / turns.length
    return { average, primary: balance === 'median' ? median(turns.toSorted((a, b) => a - b)) : average }
  }
  let changed = false
  for (const side of ['start', 'end'] as const) {
    const rows = callouts.filter((callout) => callout.textAnchor === side)
      .toSorted((a, b) => a.connectorEnd.y - b.connectorEnd.y)
    const blocks: Array<{ first: number; last: number }> = []
    for (const [index, row] of rows.entries()) {
      const block = blocks.at(-1)
      const previous = rows[index - 1]
      const clearance = previous ? row.box.top - previous.box.bottom : Infinity
      if (block && previous && clearance >= -rowGap && clearance <= fitGap &&
          row.box.left < previous.box.right && previous.box.left < row.box.right) block.last = index
      else blocks.push({ first: index, last: index })
    }
    // Subtract the stacked row heights to put all radial targets in the same
    // coordinate system. Moving the origin reseats the whole fan on the curve.
    const stack = (first: number, last: number, spacing = rowGap) => {
      const group = rows.slice(first, last + 1)
      let stackHeight = 0
      const offsets = group.map(({ box }) => {
        const rowHeight = box.bottom - box.top
        const offset = stackHeight + rowHeight / 2
        stackHeight += rowHeight + spacing
        return offset
      })
      const preferred = group.map((callout, index) => targets.get(callout.index)! - offsets[index]!)
      const sorted = preferred.toSorted((a, b) => a - b)
      let origin = median(sorted)
      if (balance === 'median') {
        // The tightest majority gives a candidate for lowering median bend.
        const middle = Math.floor(sorted.length / 2)
        let firstOfMajority = 0
        for (let index = 1; index + middle < sorted.length; index += 1) {
          if (sorted[index + middle]! - sorted[index]! < sorted[firstOfMajority + middle]! - sorted[firstOfMajority]!) {
            firstOfMajority = index
          }
        }
        origin = (sorted[firstOfMajority]! + sorted[firstOfMajority + middle]!) / 2
      }
      return { group, stackHeight, offsets, origin, outerBalance: (preferred[0]! + preferred.at(-1)!) / 2 }
    }
    const fits = (candidate: EnzymeCallout, blockers: readonly EnzymeCallout[], labelGap?: number) => {
      const { box, anchor, elbow, connectorEnd } = candidate
      const protectedContact = contact + (labelGap === undefined ? 0 : COLLISION_GAP)
      return labelBoxFitsWidth(box, width) && box.top >= VIEW_PADDING && box.bottom <= height - VIEW_PADDING &&
        distanceToLabelBox(ringCenter, box) >= ringRadius + gap - 1e-6 &&
        !boxIntersectsFeatureRing(box, ringCenter, ringRadius + protectedContact) &&
        hasNonAcuteBend(anchor, elbow, connectorEnd, minimumInterior) &&
        !segmentEntersFeatureRing(candidate.segments[1], ringCenter, ringRadius + protectedContact) &&
        blockers.every((blocker) => !conflicts(candidate, blocker, ringCenter, ringRadius, protectedContact, labelGap))
    }
    const place = (first: number, last: number, fan: ReturnType<typeof stack>, repair = false) => {
      const { group, stackHeight, offsets } = fan
      const clearance = repair ? repairGap + 1e-6 : rowGap
      const top = Math.max(topPole, VIEW_PADDING, (rows[first - 1]?.box.bottom ?? -Infinity) + clearance)
      const bottom = Math.min(bottomPole, height - VIEW_PADDING, (rows[last + 1]?.box.top ?? Infinity) - clearance)
      if (top + stackHeight > bottom) return false
      let outside: EnzymeCallout[] | undefined
      let best = bendScore(group)
      let bestLength = repair ? group.reduce((sum, callout) => sum + leaderLength(callout), 0) : 0
      let replacement: EnzymeCallout[] | undefined
      const origins = new Set([fan.origin, fan.outerBalance].map((origin) => Math.max(top, Math.min(bottom - stackHeight, origin))))
      for (const origin of origins) {
        const candidates = group.map((callout, i): EnzymeCallout => {
          const y = origin + offsets[i]!
          const sine = curveSine(center, poleHeights, y)
          const cosine = (side === 'start' ? 1 : -1) * Math.sqrt(Math.max(0, 1 - sine ** 2))
          const x = center.x + curveXOffset(axis, sine, cosine, shoulders)
          const end = { x, y }
          const dx = x - callout.connectorEnd.x, dy = y - callout.connectorEnd.y
          const box = { left: callout.box.left + dx, right: callout.box.right + dx, top: callout.box.top + dy, bottom: callout.box.bottom + dy }
          return { ...callout, x: callout.x + dx, y: callout.y + dy, box, connectorEnd: end, segments: [[callout.anchor, callout.elbow], [callout.elbow, end]] }
        })
        const next = bendScore(candidates)
        const improves = next.primary < best.primary - 1e-6 ||
          (Math.abs(next.primary - best.primary) <= 1e-6 && next.average < best.average - 1e-6)
        if (!improves) continue
        const length = repair ? candidates.reduce((sum, callout) => sum + leaderLength(callout), 0) : 0
        if (repair && (length >= bestLength - 1e-6 || next.average >= best.average - 1e-6)) continue
        if (!outside) {
          const excluded = new Set(group.map((callout) => callout.index))
          outside = [...callouts.filter((callout) => !excluded.has(callout.index)), ...(input.initialPlaced ?? [])]
        }
        const blockers = [...outside]
        if (!candidates.every((candidate) => {
          if (!fits(candidate, blockers, repair ? repairGap : input.overflowLabelGap)) return false
          blockers.push(candidate)
          return true
        })) continue
        best = next
        bestLength = length
        replacement = candidates
      }
      if (!replacement) return false
      replacement.forEach((callout, index) => {
        rows[first + index] = callout
        callouts[indices.get(callout.index)!] = callout
      })
      return true
    }
    for (let index = 0; index < blocks.length; index += 1) {
      const { first, last } = blocks[index]!
      if (first === last) continue
      let left = index, right = index
      const original = stack(first, last)
      let fan = original
      // Expand only into neighbors the preferred stack would actually touch.
      while (true) {
        const top = Math.max(topPole, Math.min(bottomPole - fan.stackHeight, fan.origin))
        const before = blocks[left - 1], after = blocks[right + 1]
        if (before && top < rows[before.last]!.box.bottom) left -= 1
        else if (after && top + fan.stackHeight > rows[after.first]!.box.top) right += 1
        else break
        fan = stack(blocks[left]!.first, blocks[right]!.last)
      }
      if (place(blocks[left]!.first, blocks[right]!.last, fan)) {
        changed = true
        index = right
      } else if ((left !== index || right !== index) && place(first, last, original)) {
        changed = true
      }
    }
    if (!changed) continue
    // Adjacent boxes can form one packed fan even when their radial targets
    // belong to separate groups. Let a displaced group recover its own slot.
    const worsened = rows.map((callout) => {
      const before = result.callouts[indices.get(callout.index)!]!
      return callout !== before && leaderTurn(callout) > leaderTurn(before) + 1e-6
    })
    const radialGroups: Array<{ first: number; last: number; repaired: boolean }> = []
    const repair = (first: number, last: number) => place(first, last, stack(first, last, repairGap + 1e-6), true)
    let first = 0
    while (first < rows.length) {
      let last = first
      let needsRepair = worsened[first]!
      while (last + 1 < rows.length) {
        const a = rows[last]!, b = rows[last + 1]!
        const spacing = (a.box.bottom - a.box.top + b.box.bottom - b.box.top) / 2 + repairGap + 1e-6
        if (Math.abs(targets.get(a.index)! - targets.get(b.index)!) >= spacing) break
        last += 1
        needsRepair ||= worsened[last]!
      }
      radialGroups.push({ first, last, repaired: needsRepair && repair(first, last) })
      first = last + 1
    }
    // A successful repair opens space beside the group. Give each immediate
    // neighbor one chance to spend it, including leaders the merge improved.
    for (const [index, { first, last, repaired }] of radialGroups.entries()) {
      if (!repaired && (radialGroups[index - 1]?.repaired || radialGroups[index + 1]?.repaired)) repair(first, last)
    }
  }
  if (!changed) return result
  const clearance = closestLabelDistance(input, ringCenter, callouts)
  return { ...result, callouts, ringToLabelGapPx: clearance - ringRadius }
}
