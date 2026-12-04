import type { Box } from './mapLayout'

const CELL_PX = 64
const MAX_CELL_SPAN = 128

/**
 * Uniform grid of boxes. A query visits every value whose box can overlap the
 * query, including pairs that only meet inside a shared cell. Pairs in
 * disjoint cells are too far apart to touch, so skipping them is exact.
 */
export class LabelNeighborhood<T> {
  private readonly cells = new Map<string, T[]>()
  private readonly values: T[] = []
  private degraded = false

  insert(box: Box, value: T) {
    this.values.push(value)
    const span = this.cellSpan(box)
    if (span.tooWide) {
      this.degraded = true
      return
    }
    this.forEachCell(span, (key) => {
      const list = this.cells.get(key)
      if (list) list.push(value)
      else this.cells.set(key, [value])
      return false
    })
  }

  /** Calls `visit` once per value. `visit` returns true to stop. */
  query(box: Box, visit: (value: T) => boolean) {
    const seen = new Set<T>()
    const span = this.cellSpan(box)
    if (this.degraded || span.tooWide) {
      for (const value of this.values) {
        if (seen.has(value)) continue
        seen.add(value)
        if (visit(value)) return true
      }
      return false
    }
    return this.forEachCell(span, (key) => {
      const list = this.cells.get(key)
      if (!list) return false
      for (const value of list) {
        if (seen.has(value)) continue
        seen.add(value)
        if (visit(value)) return true
      }
      return false
    })
  }

  private cellSpan(box: Box) {
    const x0 = Math.floor(box.left / CELL_PX)
    const x1 = Math.floor(box.right / CELL_PX)
    const y0 = Math.floor(box.top / CELL_PX)
    const y1 = Math.floor(box.bottom / CELL_PX)
    return {
      x0,
      x1,
      y0,
      y1,
      tooWide: !Number.isFinite(box.left) || x1 - x0 > MAX_CELL_SPAN || y1 - y0 > MAX_CELL_SPAN,
    }
  }

  private forEachCell(
    span: { x0: number; x1: number; y0: number; y1: number },
    visit: (key: string) => boolean,
  ) {
    for (let y = span.y0; y <= span.y1; y += 1) {
      for (let x = span.x0; x <= span.x1; x += 1) {
        if (visit(`${x}:${y}`)) return true
      }
    }
    return false
  }
}

export function expandedBox(box: Box, pad: number): Box {
  return {
    left: box.left - pad,
    right: box.right + pad,
    top: box.top - pad,
    bottom: box.bottom + pad,
  }
}

export function unionBox(boxes: readonly Box[]): Box {
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity
  for (const box of boxes) {
    left = Math.min(left, box.left)
    right = Math.max(right, box.right)
    top = Math.min(top, box.top)
    bottom = Math.max(bottom, box.bottom)
  }
  return { left, right, top, bottom }
}
