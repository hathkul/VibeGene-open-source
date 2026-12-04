import type { RestrictionSite, SiteMethylationDisplay } from './types'
import type { EnzymeCallout } from './mapLayout'

export type RankedEnzymeGroup = {
  name: string
  sites: RestrictionSite[]
  count: number
  recognitionLength: number
  sticky: boolean
  commonStickyLongCutter: boolean
  usable: boolean
  commonRank: number
}

/**
 * Classic cloning / MCS sticky 6- and 8-cutters. These get the highest label-budget
 * priority among usable sticky enzymes. Names are matched after stripping HF / trademark
 * suffixes (EcoRI-HF → EcoRI).
 */
export const COMMON_STICKY_SIX_AND_EIGHT_CUTTERS = [
  // Core MCS / cloning 6-cutters
  'EcoRI',
  'BamHI',
  'HindIII',
  'XbaI',
  'SalI',
  'XhoI',
  'NheI',
  'NdeI',
  'KpnI',
  'PstI',
  'SacI',
  'ApaI',
  'SpeI',
  'BglII',
  'ClaI',
  'MluI',
  'AgeI',
  'BsrGI',
  'Acc65I',
  'EagI',
  'NarI',
  'KasI',
  'AflII',
  'AvrII',
  'NcoI',
  'PvuI',
  // Common sticky 8-cutters
  'NotI',
  'AscI',
  'PacI',
  'SbfI',
  'FseI',
  'AsiSI',
  'SfiI',
  // Golden Gate / Type IIS — prefer familiar NEB trade names over isoschizomers
  'BsaI',
  'BsmBI',
  'BbsI',
  'SapI',
] as const

const COMMON_STICKY_RANK = new Map<string, number>(
  COMMON_STICKY_SIX_AND_EIGHT_CUTTERS.map((name, index) => [name.toLowerCase(), index]),
)

/** Built-in priority names that exist in `catalog` (exact catalog spelling). */
export function defaultEnzymePriorityOrder(catalogNames: Iterable<string>): string[] {
  const byCanonical = new Map<string, string>()
  for (const name of catalogNames) {
    const key = canonicalEnzymeLabelName(name).toLowerCase()
    if (!byCanonical.has(key)) byCanonical.set(key, name)
  }
  const resolved: string[] = []
  for (const name of COMMON_STICKY_SIX_AND_EIGHT_CUTTERS) {
    const match = byCanonical.get(name.toLowerCase())
    if (match) resolved.push(match)
  }
  return resolved
}

/** Strip HF / trademark noise so EcoRI-HF matches the EcoRI common entry. */
export function canonicalEnzymeLabelName(name: string) {
  return name
    .replace(/\u00ae/gi, '')
    .replace(/-HF$/i, '')
    .replace(/\s+/g, '')
    .trim()
}

function isUsableMethylation(display: SiteMethylationDisplay | undefined) {
  return display !== 'blocked' && display !== 'methyl-required-unavailable'
}

function isStickyOverhang(site: RestrictionSite) {
  return site.enzyme.overhang.type !== 'blunt'
}

function commonStickyRank(name: string, priorityOrder: string[]) {
  const canonical = canonicalEnzymeLabelName(name).toLowerCase()
  if (priorityOrder.length) {
    const index = priorityOrder.findIndex(
      (entry) => canonicalEnzymeLabelName(entry).toLowerCase() === canonical,
    )
    return index >= 0 ? index : Number.POSITIVE_INFINITY
  }
  return COMMON_STICKY_RANK.get(canonical) ?? Number.POSITIVE_INFINITY
}

/**
 * Rank enzymes for map/sequence label budget.
 *
 * Priority (highest first):
 * 1. Usable enzymes in the priority list (custom `priorityOrder`, else built-in common sticky 6-/8-cutters)
 * 2. Other usable sticky cutters (prefer ≥6 bp recognition, fewer sites, longer recognition)
 * 3. Usable blunt cutters (same secondary keys)
 * 4. Fully methylation-blocked / methyl-required-unavailable enzymes last
 */
export function rankEnzymeGroups(
  sites: RestrictionSite[],
  options: { priorityOrder?: string[] } = {},
): RankedEnzymeGroup[] {
  const priorityOrder = options.priorityOrder ?? []
  const byEnzyme = new Map<string, RestrictionSite[]>()
  sites.forEach((site) => {
    const list = byEnzyme.get(site.enzyme.name) ?? []
    list.push(site)
    byEnzyme.set(site.enzyme.name, list)
  })

  return [...byEnzyme.entries()]
    .map(([name, groupSites]) => {
      const primary = groupSites[0]!
      const recognitionLength = primary.enzyme.recognition.length
      const sticky = isStickyOverhang(primary)
      const usable = groupSites.some((site) => isUsableMethylation(site.methylationDisplay))
      const commonRank = commonStickyRank(name, priorityOrder)
      const commonStickyLongCutter = usable && Number.isFinite(commonRank)
      return {
        name,
        sites: groupSites,
        count: groupSites.length,
        recognitionLength,
        sticky,
        commonStickyLongCutter,
        usable,
        commonRank,
      }
    })
    .toSorted((a, b) => {
      if (a.usable !== b.usable) return a.usable ? -1 : 1

      const aCommon = a.commonStickyLongCutter ? 1 : 0
      const bCommon = b.commonStickyLongCutter ? 1 : 0
      if (aCommon !== bCommon) return bCommon - aCommon
      if (a.commonStickyLongCutter && b.commonStickyLongCutter && a.commonRank !== b.commonRank) {
        return a.commonRank - b.commonRank
      }

      if (a.sticky !== b.sticky) return a.sticky ? -1 : 1

      const aSixPlus = a.recognitionLength >= 6 ? 1 : 0
      const bSixPlus = b.recognitionLength >= 6 ? 1 : 0
      if (aSixPlus !== bSixPlus) return bSixPlus - aSixPlus
      if (a.count !== b.count) return a.count - b.count
      if (a.recognitionLength !== b.recognitionLength) return b.recognitionLength - a.recognitionLength
      return a.name.localeCompare(b.name)
    })
}

/**
 * Select sites for labeling under a budget with a hard all-or-none rule:
 * if an enzyme has N sites, either all N labels are kept or the enzyme is skipped.
 */
export function selectEnzymeSitesAllOrNone(
  sites: RestrictionSite[],
  budget: number,
  options: { priorityOrder?: string[] } = {},
): RestrictionSite[] {
  const ranked = rankEnzymeGroups(sites, options)
  const selected: RestrictionSite[] = []
  let used = 0
  for (const group of ranked) {
    if (used + group.count > budget) continue
    selected.push(...group.sites)
    used += group.count
  }
  return selected
}

export function expectedEnzymeSiteCounts(sites: RestrictionSite[]): Map<string, number> {
  const counts = new Map<string, number>()
  sites.forEach((site) => {
    if (site.match === '__feature_callout__' || site.match.startsWith('__primer_callout__')) return
    enzymeNamesFromCalloutLabel(site.enzyme.name).forEach((name) => {
      counts.set(name, (counts.get(name) ?? 0) + 1)
    })
  })
  return counts
}

function enzymeNamesFromCalloutLabel(name: string): string[] {
  return name
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

/**
 * After layout, drop every callout that mentions an enzyme whose placed count
 * is below the expected site count (never show 1 of 3 AclI labels).
 */
export function enforceAllOrNoneEnzymeCallouts(
  callouts: EnzymeCallout[],
  expectedByEnzyme: Map<string, number>,
): { callouts: EnzymeCallout[]; droppedEnzymes: string[] } {
  if (!expectedByEnzyme.size) return { callouts, droppedEnzymes: [] }

  const placedByEnzyme = new Map<string, number>()
  callouts.forEach((callout) => {
    if (callout.site.match === '__feature_callout__' || callout.site.match.startsWith('__primer_callout__')) return
    enzymeNamesFromCalloutLabel(callout.site.enzyme.name).forEach((name) => {
      placedByEnzyme.set(name, (placedByEnzyme.get(name) ?? 0) + 1)
    })
  })

  const droppedEnzymes: string[] = []
  expectedByEnzyme.forEach((expected, name) => {
    const placed = placedByEnzyme.get(name) ?? 0
    // Only punish partial sets (1 of 3). Zero placements already satisfy all-or-none (show none).
    if (placed > 0 && placed < expected) droppedEnzymes.push(name)
  })
  if (!droppedEnzymes.length) return { callouts, droppedEnzymes }

  const dropped = new Set(droppedEnzymes)
  return {
    callouts: callouts.filter((callout) => {
      if (callout.site.match === '__feature_callout__' || callout.site.match.startsWith('__primer_callout__')) return true
      return !enzymeNamesFromCalloutLabel(callout.site.enzyme.name).some((name) => dropped.has(name))
    }),
    droppedEnzymes,
  }
}
