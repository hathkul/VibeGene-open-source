// @vitest-environment jsdom
/**
 * End-to-end circular map benchmark: renders the production `PlasmidMap` for a deterministic
 * sample of stock vectors and records cold layout time, router work, viewport fill, and the
 * bend angles of the leaders that were actually drawn.
 *
 * Run through `npm run router:app-bench` (see README). Output stays under `.cache/`.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { enzymePoolForSettings, defaultEnzymePreferences } from '../../src/domain/enzymePreferences'
import { findRestrictionSites } from '../../src/domain/enzymes'
import { filterRestrictionSitesForEnzymeSet } from '../../src/domain/restrictionSiteFilters'
import { parseSnapGene } from '../../src/domain/snapGeneParser'
import { initSnapGeneLzma } from '../../src/domain/snapgeneLzma'
import type { RestrictionSite, SequenceRecord } from '../../src/domain/types'
import { PlasmidMap } from '../../src/presentation/map/PlasmidMap'
import { defaultDisplaySettings, type DisplaySettings } from '../../src/presentation/sequence'

const routerStats = vi.hoisted(() => ({ calls: 0, ms: 0, depth: 0 }))

vi.mock('../../src/domain/circularConceptRouter', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/domain/circularConceptRouter')>()
  const timed = <Args extends unknown[], Result>(fn: (...args: Args) => Result) => (...args: Args): Result => {
    const outermost = routerStats.depth === 0
    const started = performance.now()
    routerStats.depth += 1
    try {
      return fn(...args)
    } finally {
      routerStats.depth -= 1
      if (outermost) {
        routerStats.calls += 1
        routerStats.ms += performance.now() - started
      }
    }
  }
  return {
    ...original,
    layoutCircularConceptCalloutsStrict: timed(original.layoutCircularConceptCalloutsStrict),
  }
})

// jsdom has no canvas; the map then uses its per-character width estimate. Returning null
// directly avoids one "not implemented" console report per measured label.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext

type EnzymeSet = DisplaySettings['enzymes']['set']
type Row = {
  model: string
  profile: string
  viewport: string
  labels: number
  status: string
  renderMs: number
  routerMs: number
  routerCalls: number
  ringDiameter: number
  ringFill: number
  /** Post-route enlargement applied by the viewport fill; 1 means the map is drawn as routed. */
  fillScale: number
  /** The ring was routed at the drawn size, so the fill scale stays 1. */
  builtNative: boolean
  /** Why a native drawn-size rebuild was declined. Empty when it was not attempted or was kept. */
  drawnSizeFallback: string
  verticalFill: number
  overflowY: number
  overflowX: number
  bendMedian: number
  bendP90: number
  bendMax: number
  bendOver60: number
  /** Mean drawn leader length (both segments), in CSS pixels. */
  leaderMean: number
  /** Hash of every drawn leader, rounded to 0.01 px, for byte-for-byte layout comparisons. */
  geometry: string
}

const stockDirectory = process.env.ROUTER_BENCH_STOCK ?? 'Stock vectors'
const outDirectory = process.env.ROUTER_BENCH_OUT ?? '.cache/circular-router-rig/app-bench'
const sampleSize = Number(process.env.ROUTER_BENCH_LIMIT ?? 40)
const runLabel = process.env.ROUTER_BENCH_LABEL ?? 'run'
// Optional rendered-map dump for visual inspection; SVGs contain construct names, so keep them local.
const svgDirectory = process.env.ROUTER_BENCH_SVG ? join(outDirectory, `${runLabel}-svg`) : null
const viewports = (process.env.ROUTER_BENCH_VIEWPORTS ?? '1100x800,1440x900,780x560')
  .split(',').map((entry) => entry.split('x').map(Number) as [number, number])
const profiles = (process.env.ROUTER_BENCH_PROFILES ?? 'unique-six-plus,unique-dual,six-plus')
  .split(',') as EnzymeSet[]
// Optional subset of sample ordinals (`stock-005,stock-039`); ordinals follow ROUTER_BENCH_LIMIT.
const modelFilter = process.env.ROUTER_BENCH_MODELS ? new Set(process.env.ROUTER_BENCH_MODELS.split(',')) : null
// Optional radius-search trace: turns on the map's `routerDebug` and `routerProfile` URL flags and
// writes every `[router]` console line to `<label>-trace.jsonl`. Timings are not comparable when set.
const traceEnabled = Boolean(process.env.ROUTER_BENCH_TRACE)
const traceLines: string[] = []
let traceContext = ''
if (traceEnabled) {
  window.history.replaceState(null, '', '?routerDebug=1&routerProfile=1')
  const printInfo = console.info.bind(console)
  console.info = (...args: unknown[]) => {
    if (typeof args[0] !== 'string' || !args[0].startsWith('[router]')) return printInfo(...args)
    traceLines.push(JSON.stringify({ map: traceContext, tag: args[0], detail: args.slice(1).map(String).join(' ') }))
  }
  // The profile flag also prints grouped tables, which are not part of the trace.
  console.groupCollapsed = () => {}
  console.groupEnd = () => {}
  console.table = () => {}
  console.log = () => {}
}

function dnaFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...dnaFiles(path))
    else if (entry.isFile() && /\.dna$/i.test(entry.name)) files.push(path)
  }
  return files.sort()
}

function circularSample(limit: number): SequenceRecord[] {
  const files = dnaFiles(stockDirectory)
  const records: SequenceRecord[] = []
  // A fixed stride keeps the sample deterministic and spread across every stock folder.
  const stride = Math.max(1, Math.floor(files.length / (limit * 1.25)))
  for (let index = 0; index < files.length && records.length < limit; index += stride) {
    try {
      const record = parseSnapGene(readFileSync(files[index]!), basename(files[index]!), { skipTraces: true })
      if (record.molecule === 'dna' && record.topology === 'circular' && record.sequence.length) records.push(record)
    } catch {
      // Unreadable stock files are not part of the measured cohort.
    }
  }
  return records
}

function quantile(sorted: number[], fraction: number) {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!
}

/** Leader bend as deviation from a straight line: 0° is straight, larger is a sharper kink. */
function leaderBends(svg: SVGSVGElement) {
  const bends: number[] = []
  const lengths: number[] = []
  const points: Array<{ x: number; y: number }> = []
  let hash = 2166136261
  svg.querySelectorAll('polyline').forEach((polyline) => {
    const leader = (polyline.getAttribute('points') ?? '').trim().split(/\s+/)
      .map((pair) => pair.split(',').map(Number)).filter((pair) => pair.length === 2 && pair.every(Number.isFinite))
    if (leader.length !== 3) return
    for (const value of leader.flat()) {
      hash = Math.imul(hash ^ Math.round(value * 100), 16777619)
    }
    const [[ax, ay], [ex, ey], [cx, cy]] = leader as [[number, number], [number, number], [number, number]]
    points.push({ x: ax, y: ay }, { x: cx, y: cy })
    const first = Math.hypot(ex - ax, ey - ay)
    const second = Math.hypot(cx - ex, cy - ey)
    lengths.push(first + second)
    if (first < 0.5 || second < 0.5) {
      bends.push(0)
      return
    }
    const cosine = ((ex - ax) * (cx - ex) + (ey - ay) * (cy - ey)) / (first * second)
    bends.push(Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI)
  })
  return { bends: bends.sort((a, b) => a - b), lengths, points, geometry: (hash >>> 0).toString(16).padStart(8, '0') }
}

async function measure(
  modelId: string,
  record: SequenceRecord,
  sites: RestrictionSite[],
  profile: EnzymeSet,
  width: number,
  height: number,
): Promise<Row> {
  traceContext = `${modelId} ${profile} ${width}x${height}`
  routerStats.calls = 0
  routerStats.ms = 0
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const viewportWidth = Math.floor(width / 6) * 6
  const viewportHeight = Math.floor(height / 6) * 6
  const mapSize = Math.max(320, Math.floor(Math.min(width, height) / 6) * 6)
  const displaySettings: DisplaySettings = {
    ...defaultDisplaySettings,
    enzymes: { ...defaultDisplaySettings.enzymes, set: profile },
  }
  const noop = () => {}
  const started = performance.now()
  await act(async () => {
    root.render(
      <PlasmidMap
        mapSize={mapSize}
        viewportWidth={viewportWidth}
        viewportHeight={viewportHeight}
        minLocked={false}
        record={record}
        restrictionSites={sites}
        primerBindings={[]}
        annotationFeatures={record.features}
        displaySettings={displaySettings}
        enzymePreferences={defaultEnzymePreferences}
        selectedRange={null}
        selectedFeatureId={null}
        selectedPrimerId={null}
        onSelect={noop}
        onRangeSelect={noop}
        onPrimerSelect={noop}
        onRestrictionSelect={noop}
        onEnzymeInfo={noop}
        onFeatureEdit={noop}
      />,
    )
  })
  const renderMs = performance.now() - started
  const svg = host.querySelector('svg.plasmid-map') as SVGSVGElement | null
  if (!svg) throw new Error('PlasmidMap did not render')
  const ring = svg.querySelector('circle.map-backbone.outer')
  const ringRadius = Number(ring?.getAttribute('r') ?? 0)
  const ringY = Number(ring?.getAttribute('cy') ?? 0)
  const [, viewTop = 0, , viewHeight = viewportHeight] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number)
  const svgWidth = Number(svg.getAttribute('width') ?? viewportWidth)
  const svgHeight = Number(svg.getAttribute('height') ?? viewportHeight)
  const unitsPerPixel = viewHeight / Math.max(1, svgHeight)
  const { bends, lengths, points, geometry } = leaderBends(svg)
  // Label text is one row tall; include it so the vertical extent reflects drawn content.
  const top = Math.min(ringY - ringRadius, ...points.map((point) => point.y - 8))
  const bottom = Math.max(ringY + ringRadius, ...points.map((point) => point.y + 8))
  const row: Row = {
    model: modelId,
    profile,
    viewport: `${width}x${height}`,
    labels: bends.length,
    status: svg.getAttribute('data-router-selection-status') ?? 'unknown',
    renderMs,
    routerMs: routerStats.ms,
    routerCalls: routerStats.calls,
    ringDiameter: 2 * ringRadius / unitsPerPixel,
    ringFill: 2 * ringRadius / unitsPerPixel / Math.min(viewportWidth, viewportHeight),
    fillScale: Number(svg.getAttribute('data-router-fill-scale') ?? 1),
    builtNative: svg.getAttribute('data-router-built-at-drawn-size') === '1',
    drawnSizeFallback: svg.getAttribute('data-router-drawn-size-fallback') ?? '',
    verticalFill: Math.min(1, (Math.min(bottom, viewTop + viewHeight) - Math.max(top, viewTop)) / unitsPerPixel / viewportHeight),
    overflowY: Math.max(0, svgHeight - viewportHeight),
    overflowX: Math.max(0, svgWidth - viewportWidth),
    bendMedian: quantile(bends, 0.5),
    bendP90: quantile(bends, 0.9),
    bendMax: bends.at(-1) ?? 0,
    bendOver60: bends.filter((bend) => bend > 60).length,
    leaderMean: lengths.length ? lengths.reduce((sum, value) => sum + value, 0) / lengths.length / unitsPerPixel : 0,
    geometry,
  }
  if (svgDirectory) {
    mkdirSync(svgDirectory, { recursive: true })
    writeFileSync(join(svgDirectory, `${modelId}-${profile}-${width}x${height}.svg`), svg.outerHTML)
  }
  await act(async () => root.unmount())
  host.remove()
  return row
}

function summarize(rows: Row[]) {
  const column = (key: keyof Row) => rows.map((row) => Number(row[key])).sort((a, b) => a - b)
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
  const round = (value: number) => Number(value.toFixed(2))
  const fitted = rows.filter((row) => row.overflowY === 0 && row.overflowX === 0)
  return {
    maps: rows.length,
    labelsMedian: quantile(column('labels'), 0.5),
    renderMsMedian: round(quantile(column('renderMs'), 0.5)),
    renderMsP90: round(quantile(column('renderMs'), 0.9)),
    renderMsMax: round(column('renderMs').at(-1) ?? 0),
    routerMsMedian: round(quantile(column('routerMs'), 0.5)),
    routerMsP90: round(quantile(column('routerMs'), 0.9)),
    routerMsMax: round(column('routerMs').at(-1) ?? 0),
    routerCallsMedian: quantile(column('routerCalls'), 0.5),
    routerCallsMax: column('routerCalls').at(-1) ?? 0,
    validFitRate: round(rows.filter((row) => row.status === 'valid-fit').length / Math.max(1, rows.length)),
    validOverflowRate: round(rows.filter((row) => row.status === 'valid-overflow').length / Math.max(1, rows.length)),
    fallbackRate: round(rows.filter((row) => row.status.endsWith('fallback')).length / Math.max(1, rows.length)),
    ringFillMean: round(mean(column('ringFill'))),
    verticalFillMeanFitted: round(mean(fitted.map((row) => row.verticalFill))),
    bendMedianMean: round(mean(column('bendMedian'))),
    bendP90Mean: round(mean(column('bendP90'))),
    bendMaxMean: round(mean(column('bendMax'))),
    bendMaxWorst: round(column('bendMax').at(-1) ?? 0),
    leadersOver60: rows.reduce((sum, row) => sum + row.bendOver60, 0),
  }
}

it('benchmarks production circular maps on stock vectors', async () => {
  await initSnapGeneLzma()
  const records = circularSample(sampleSize)
  expect(records.length).toBeGreaterThan(0)
  const rows: Row[] = []
  for (const [recordIndex, record] of records.entries()) {
    // Stock file names stay out of generated output; the ordinal is stable for a given sample.
    const modelId = `stock-${String(recordIndex + 1).padStart(3, '0')}`
    if (modelFilter && !modelFilter.has(modelId)) continue
    for (const profile of profiles) {
      const settings = { ...defaultDisplaySettings.enzymes, set: profile }
      const pool = enzymePoolForSettings(settings, defaultEnzymePreferences)
      const sites = filterRestrictionSitesForEnzymeSet(
        findRestrictionSites(record.sequence, pool, { construct: record.construct, topology: record.topology }),
        settings,
      )
      for (const [width, height] of viewports) {
        rows.push(await measure(modelId, record, sites, profile, width, height))
      }
    }
    console.info(`[app-bench] ${recordIndex + 1}/${records.length}`)
  }

  const groups: Record<string, ReturnType<typeof summarize>> = { all: summarize(rows) }
  for (const profile of profiles) groups[`profile:${profile}`] = summarize(rows.filter((row) => row.profile === profile))
  for (const [width, height] of viewports) {
    groups[`viewport:${width}x${height}`] = summarize(rows.filter((row) => row.viewport === `${width}x${height}`))
  }
  mkdirSync(outDirectory, { recursive: true })
  const header = Object.keys(rows[0]!) as Array<keyof Row>
  writeFileSync(join(outDirectory, `${runLabel}.csv`), [
    header.join(','),
    ...rows.map((row) => header.map((key) => typeof row[key] === 'number' ? Number(row[key]).toFixed(2) : row[key]).join(',')),
  ].join('\n'))
  writeFileSync(join(outDirectory, `${runLabel}.json`), JSON.stringify({ groups, rows }, null, 2))
  if (traceEnabled) writeFileSync(join(outDirectory, `${runLabel}-trace.jsonl`), traceLines.join('\n'))
  console.info(`[app-bench] ${JSON.stringify(groups, null, 2)}`)
}, 3_600_000)
