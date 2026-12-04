import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { createRequire } from 'node:module'
import { parseSnapGene } from '../../src/domain/snapGeneParser'
import { initSnapGeneLzma } from '../../src/domain/snapgeneLzma'
import { enzymes, findRestrictionSites } from '../../src/domain/enzymes'
import { buildNonredundantCommercialSet, defaultEnzymePreferences } from '../../src/domain/enzymePreferences'
import { syntheticCorpus, type LabelCorpus, type LabelModel, type ModelLabel } from './models'

async function dnaFiles(directory: string): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await dnaFiles(path))
    else if (entry.isFile() && /\.dna$/i.test(entry.name)) files.push(path)
  }
  return files
}

const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (markup: string) => { window: { DOMParser: typeof DOMParser; close(): void } }
}

function evenlySample(labels: ModelLabel[], limit: number) {
  if (labels.length <= limit) return labels
  return Array.from({ length: limit }, (_, i) => labels[Math.floor((i + 0.5) * labels.length / limit)]!)
}

export async function importStock(directory: string, maxLabels: number): Promise<LabelCorpus> {
  const files = (await dnaFiles(directory)).sort()
  const dom = new JSDOM('')
  Object.assign(globalThis, { DOMParser: dom.window.DOMParser })
  try {
    await initSnapGeneLzma()
    const catalog = buildNonredundantCommercialSet(defaultEnzymePreferences.supplierOrder, enzymes)
      .filter((enzyme) => enzyme.recognition.replace(/[^ACGT]/gi, '').length >= 6)
    const corpus = syntheticCorpus()
    const stock = { discovered: files.length, circular: 0, nonCircular: 0, unreadable: 0, truncatedProfiles: 0 }

    corpus.stock = stock

    for (const [index, path] of files.entries()) {
      try {
        const record = parseSnapGene(await readFile(path), basename(path), { skipTraces: true })
        if (record.molecule !== 'dna' || record.topology !== 'circular' || !record.sequence.length) {
          stock.nonCircular++
          continue
        }
        const length = record.sequence.length
        const sites = findRestrictionSites(record.sequence, catalog, { topology: 'circular', maxSitesPerEnzyme: 4, noCache: true })
        const counts = new Map<string, number>()
        for (const site of sites) counts.set(site.enzyme.name, (counts.get(site.enzyme.name) ?? 0) + 1)
        const makeLabel = (position: number, textCharacters: number, kind: ModelLabel['kind']): ModelLabel => ({
          turn: (((position % length) + length) % length) / length,
          width: Math.round(Math.max(28, Math.min(260, textCharacters * 6.5 + (kind === 'feature' ? 16 : 8)))),
          height: kind === 'feature' ? 25 : kind === 'primer' ? 18 : 16,
          kind,
        })
        const annotations: ModelLabel[] = []
        for (const feature of record.features) {
          if (!feature.name || feature.visible === false || feature.mapTrack === 'ruler') continue
          const location = feature.locations[0]
          if (!location) continue
          const span = (location.end - location.start + length) % length
          // Hold the label set fixed across radii. Small features stand in for external features.
          if (span / length <= 0.04) annotations.push(makeLabel(location.start + span / 2, feature.name.length, 'feature'))
        }
        for (const primer of record.primers) {
          if (primer.visible === false) continue
          for (const binding of primer.bindings ?? []) {
            annotations.push(makeLabel(
              binding.strand === 'reverse' ? binding.templateEnd - 1 : binding.templateStart,
              primer.name.length + 2 * String(length).length + 8,
              'primer',
            ))
          }
        }

        const id = String(index + 1).padStart(4, '0')
        for (const density of ['compact', 'dense'] as const) {
          const selected = sites.filter((site) => (counts.get(site.enzyme.name) ?? 0) <= (density === 'dense' ? 3 : 1))
          const labels = [
            ...annotations,
            ...selected.map((site) => makeLabel(site.start, site.enzyme.name.length + String(length).length + 4, 'site')),
          ].sort((a, b) => a.turn - b.turn)
          if (labels.length > maxLabels) stock.truncatedProfiles++
          const model: LabelModel = {
            id: `stock-${id}-${density}`, name: `Stock ${id} · ${density}`,
            profile: density === 'compact' ? 'stock-compact' : 'stock-dense',
            sourceLabelCount: labels.length,
            labels: evenlySample(labels, maxLabels),
          }
          corpus.models.push(model)
        }
        stock.circular++
      } catch {
        // Do not copy file names, document metadata or parser messages into the geometry corpus.
        stock.unreadable++
      }
      if ((index + 1) % 200 === 0) console.info(`Read ${index + 1}/${files.length} stock files`)
    }
    return corpus
  } finally {
    dom.window.close()
  }
}
