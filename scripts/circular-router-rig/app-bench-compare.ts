/**
 * Paired comparison of two `router:app-bench` runs.
 *
 *   node --import tsx scripts/circular-router-rig/app-bench-compare.ts before.json after.json
 */
import { readFileSync } from 'node:fs'

type Row = Record<string, number | string>
type Run = { rows: Row[] }

const [beforePath, afterPath] = process.argv.slice(2)
if (!beforePath || !afterPath) {
  throw new Error('Usage: app-bench-compare.ts <before.json> <after.json>')
}

const load = (path: string) => (JSON.parse(readFileSync(path, 'utf8')) as Run).rows
const rowKey = (row: Row) => `${row.model}|${row.profile}|${row.viewport}`
const before = new Map(load(beforePath).map((row) => [rowKey(row), row]))
const pairs = load(afterPath).flatMap((row) => {
  const previous = before.get(rowKey(row))
  return previous ? [{ previous, row }] : []
})
if (!pairs.length) throw new Error('The two runs share no model/profile/viewport rows')

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const mean = (values: number[]) => sum(values) / Math.max(1, values.length)
const quantile = (values: number[], fraction: number) => {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0
}
const format = (value: number) => value.toFixed(2).padStart(10)

function report(title: string, selected: typeof pairs) {
  if (!selected.length) return
  const column = (side: 'previous' | 'row', key: string) => selected.map((pair) => Number(pair[side][key]))
  const rate = (side: 'previous' | 'row', predicate: (row: Row) => boolean) =>
    selected.filter((pair) => predicate(pair[side])).length / selected.length
  const identical = selected.filter((pair) => pair.previous.geometry !== undefined && pair.previous.geometry === pair.row.geometry).length
  console.info(`\n${title}: ${selected.length} paired maps, ${identical} with identical leader geometry`)
  console.info(`${'metric'.padEnd(34)}${'before'.padStart(10)}${'after'.padStart(10)}`)
  const line = (label: string, previous: number, next: number) =>
    console.info(`${label.padEnd(34)}${format(previous)}${format(next)}`)

  for (const [label, key, fraction] of [
    ['router ms, median', 'routerMs', 0.5],
    ['router ms, p90', 'routerMs', 0.9],
    ['router ms, max', 'routerMs', 1],
    ['render ms, median', 'renderMs', 0.5],
    ['render ms, p90', 'renderMs', 0.9],
  ] as const) {
    line(label, quantile(column('previous', key), fraction), quantile(column('row', key), fraction))
  }
  line('router ms, total', sum(column('previous', 'routerMs')), sum(column('row', 'routerMs')))
  line('valid-fit rate', rate('previous', (row) => row.status === 'valid-fit'), rate('row', (row) => row.status === 'valid-fit'))
  line('valid-overflow rate', rate('previous', (row) => row.status === 'valid-overflow'), rate('row', (row) => row.status === 'valid-overflow'))
  line('fallback rate', rate('previous', (row) => String(row.status).endsWith('fallback')), rate('row', (row) => String(row.status).endsWith('fallback')))
  for (const [label, key] of [
    ['ring fill (diameter / short side)', 'ringFill'],
    ['vertical fill', 'verticalFill'],
    ['vertical scroll px', 'overflowY'],
    ['bend median, mean of maps', 'bendMedian'],
    ['bend p90, mean of maps', 'bendP90'],
    ['bend max, mean of maps', 'bendMax'],
    ['leaders bent over 60°, per map', 'bendOver60'],
    ['leader length px, mean of maps', 'leaderMean'],
  ] as const) {
    line(label, mean(column('previous', key)), mean(column('row', key)))
  }
  // A scroll shorter than a tenth of the stage is a near miss, not a map that needed scrolling.
  const nearMiss = (row: Row) => {
    const [, height] = String(row.viewport).split('x').map(Number)
    return Number(row.overflowY) > 0 && Number(row.overflowY) <= (height ?? 0) * 0.1
  }
  line('scrolls under 10% of height', rate('previous', nearMiss), rate('row', nearMiss))
  // Older result files predate the fill-scale column; they read as "drawn as routed".
  const fillScale = (row: Row) => Number(row.fillScale ?? 1)
  line('fill scale, mean of maps', mean(selected.map((pair) => fillScale(pair.previous))), mean(selected.map((pair) => fillScale(pair.row))))
  line('enlarged over 10% after routing', rate('previous', (row) => fillScale(row) > 1.1), rate('row', (row) => fillScale(row) > 1.1))
  // Older result files predate the native-rebuild column.
  const builtNative = (row: Row) => row.builtNative === true
  line('built at drawn size', rate('previous', builtNative), rate('row', builtNative))
  line('bend max, worst map', quantile(column('previous', 'bendMax'), 1), quantile(column('row', 'bendMax'), 1))

  // Paired wins use a 1° / 1 px dead band so run-to-run rounding does not count as a change.
  for (const [label, key, tolerance] of [
    ['bend median', 'bendMedian', 1],
    ['bend max', 'bendMax', 1],
    ['ring diameter', 'ringDiameter', 1],
  ] as const) {
    const deltas = selected.map((pair) => Number(pair.row[key]) - Number(pair.previous[key]))
    const lower = deltas.filter((delta) => delta < -tolerance).length
    const higher = deltas.filter((delta) => delta > tolerance).length
    console.info(`${`paired ${label}`.padEnd(34)} lower ${lower}, higher ${higher}, same ${deltas.length - lower - higher}`)
  }
}

/**
 * A layout that fits a small stage also fits a larger one, so growing the stage should not cost
 * the fit or sharpen the leaders. Count the model/profile pairs where it does, per run.
 */
function viewportGrowthReport(selected: typeof pairs) {
  const size = (row: Row) => String(row.viewport).split('x').map(Number) as [number, number]
  const tally = (side: 'previous' | 'row') => {
    const groups = new Map<string, Row[]>()
    for (const pair of selected) {
      const row = pair[side]
      const key = `${row.model}|${row.profile}`
      groups.set(key, [...(groups.get(key) ?? []), row])
    }
    const counts = {
      steps: 0, lostFit: 0, sharperMax: 0, sharperMedian: 0, smallerRing: 0,
      fitSteps: 0, fitSharperMax: 0, fitSharperMedian: 0, fitSmallerRing: 0,
    }
    for (const rows of groups.values()) {
      for (const small of rows) {
        for (const large of rows) {
          const [smallWidth, smallHeight] = size(small)
          const [largeWidth, largeHeight] = size(large)
          if (small === large || largeWidth < smallWidth || largeHeight < smallHeight) continue
          const sharperMax = Number(large.bendMax) > Number(small.bendMax) + 5
          const sharperMedian = Number(large.bendMedian) > Number(small.bendMedian) + 5
          const smallerRing = Number(large.ringDiameter) < Number(small.ringDiameter) - 1
          counts.steps += 1
          if (sharperMax) counts.sharperMax += 1
          if (sharperMedian) counts.sharperMedian += 1
          if (smallerRing) counts.smallerRing += 1
          // A map that scrolls has room a fitted map lacks, so its leaders are not a fair
          // reference. Steps that start from a fit are the like-for-like comparison.
          if (small.status !== 'valid-fit') continue
          counts.fitSteps += 1
          if (large.status !== 'valid-fit') counts.lostFit += 1
          if (sharperMax) counts.fitSharperMax += 1
          if (sharperMedian) counts.fitSharperMedian += 1
          if (smallerRing) counts.fitSmallerRing += 1
        }
      }
    }
    return counts
  }
  const previous = tally('previous')
  const next = tally('row')
  if (!next.steps) return
  console.info(`\nGrowing the stage: ${next.steps} smaller-to-larger viewport steps`)
  console.info(`${'steps where the larger stage'.padEnd(34)}${'before'.padStart(10)}${'after'.padStart(10)}`)
  for (const [label, key] of [
    ['has bend max over 5° worse', 'sharperMax'],
    ['has bend median over 5° worse', 'sharperMedian'],
    ['draws a smaller ring', 'smallerRing'],
    ['starts from a valid fit', 'fitSteps'],
    ['  and loses the fit', 'lostFit'],
    ['  and has bend max over 5° worse', 'fitSharperMax'],
    ['  and has bend median 5° worse', 'fitSharperMedian'],
    ['  and draws a smaller ring', 'fitSmallerRing'],
  ] as const) {
    console.info(`${label.padEnd(34)}${String(previous[key]).padStart(10)}${String(next[key]).padStart(10)}`)
  }
}

report('All', pairs)
viewportGrowthReport(pairs)
for (const profile of new Set(pairs.map((pair) => String(pair.row.profile)))) {
  report(`Profile ${profile}`, pairs.filter((pair) => pair.row.profile === profile))
}
for (const viewport of new Set(pairs.map((pair) => String(pair.row.viewport)))) {
  report(`Viewport ${viewport}`, pairs.filter((pair) => pair.row.viewport === viewport))
}
