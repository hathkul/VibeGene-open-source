import { describe, expect, it } from 'vitest'
import {
  enforceAllOrNoneEnzymeCallouts,
  expectedEnzymeSiteCounts,
  rankEnzymeGroups,
  selectEnzymeSitesAllOrNone,
} from '../src/domain/enzymeLabelBudget'
import type { EnzymeCallout } from '../src/domain/mapLayout'
import type { RestrictionEnzyme, RestrictionSite, SiteMethylationDisplay } from '../src/domain/types'

function enzyme(
  name: string,
  options: {
    recognition?: string
    overhang?: RestrictionEnzyme['overhang']
  } = {},
): RestrictionEnzyme {
  const recognition = options.recognition ?? 'GAATTC'
  return {
    name,
    notation: 'G/AATTC',
    recognition,
    cutTop: 1,
    cutBottom: Math.max(1, recognition.length - 1),
    type: 'II',
    overhang: options.overhang ?? { type: "5'", sequence: 'AATT', length: 4 },
    manufacturers: [],
    notes: [],
  }
}

function site(
  name: string,
  start: number,
  options: {
    recognition?: string
    overhang?: RestrictionEnzyme['overhang']
    methylationDisplay?: SiteMethylationDisplay
  } = {},
): RestrictionSite {
  const recognition = options.recognition ?? 'GAATTC'
  return {
    enzyme: enzyme(name, { recognition, overhang: options.overhang }),
    start,
    end: start + recognition.length,
    match: recognition,
    cutTop: start + 1,
    cutBottom: start + Math.max(1, recognition.length - 1),
    methylationDisplay: options.methylationDisplay,
  }
}

function callout(name: string, start: number, index: number): EnzymeCallout {
  const s = site(name, start)
  return {
    site: s,
    index,
    anchor: { x: 0, y: 0 },
    elbow: { x: 1, y: 0 },
    connectorEnd: { x: 2, y: 0 },
    x: 2,
    y: 0,
    label: name,
    textAnchor: 'start',
    box: { left: 2, right: 40, top: 0, bottom: 12 },
    segments: [
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      [
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ],
    ],
  }
}

describe('enzymeLabelBudget', () => {
  it('keeps all-or-none enzyme groups within budget', () => {
    const sites = [
      site('AclI', 10),
      site('AclI', 100),
      site('AclI', 200),
      site('EcoRI', 50),
      site('BamHI', 60),
      site('BamHI', 70),
    ]
    // Budget 4: EcoRI(1) + BamHI(2) = 3, AclI(3) does not fit → skip AclI entirely
    const selected = selectEnzymeSitesAllOrNone(sites, 4)
    const names = selected.map((s) => s.enzyme.name)
    expect(names.filter((n) => n === 'AclI')).toHaveLength(0)
    expect(names.filter((n) => n === 'EcoRI')).toHaveLength(1)
    expect(names.filter((n) => n === 'BamHI')).toHaveLength(2)
  })

  it('prioritizes common sticky 6/8-cutters over other sticky and blunt enzymes', () => {
    const ranked = rankEnzymeGroups([
      site('SmaI', 10, {
        recognition: 'CCCGGG',
        overhang: { type: 'blunt', sequence: null, length: 0 },
      }),
      site('AclI', 20, { recognition: 'AACGTT' }),
      site('NotI', 30, { recognition: 'GCGGCCGC' }),
      site('EcoRI-HF', 40),
    ])
    expect(ranked.map((group) => group.name)).toEqual(['EcoRI-HF', 'NotI', 'AclI', 'SmaI'])
  })

  it('honors a custom priorityOrder over the built-in common sticky list', () => {
    const ranked = rankEnzymeGroups(
      [
        site('EcoRI', 10),
        site('BamHI', 20),
        site('AclI', 30, { recognition: 'AACGTT' }),
      ],
      { priorityOrder: ['AclI', 'BamHI'] },
    )
    expect(ranked.map((group) => group.name)).toEqual(['AclI', 'BamHI', 'EcoRI'])
  })

  it('deprioritizes fully methylation-blocked enzymes behind usable ones', () => {
    const ranked = rankEnzymeGroups([
      site('EcoRI', 10, { methylationDisplay: 'blocked' }),
      site('AclI', 20, { recognition: 'AACGTT' }),
      site('BamHI', 30),
    ])
    expect(ranked.map((group) => group.name)).toEqual(['BamHI', 'AclI', 'EcoRI'])
    expect(ranked[2]?.usable).toBe(false)
  })

  it('prefers sticky cutters over blunt cutters when both are usable', () => {
    const ranked = rankEnzymeGroups([
      site('SmaI', 10, {
        recognition: 'CCCGGG',
        overhang: { type: 'blunt', sequence: null, length: 0 },
      }),
      site('AclI', 20, { recognition: 'AACGTT' }),
    ])
    expect(ranked.map((group) => group.name)).toEqual(['AclI', 'SmaI'])
  })

  it('never keeps a partial enzyme after placement', () => {
    const expected = new Map([
      ['AclI', 3],
      ['EcoRI', 1],
    ])
    const placed = [callout('AclI', 10, 0), callout('AclI', 100, 1), callout('EcoRI', 50, 2)]
    const { callouts, droppedEnzymes } = enforceAllOrNoneEnzymeCallouts(placed, expected)
    expect(droppedEnzymes).toContain('AclI')
    expect(callouts.map((c) => c.site.enzyme.name)).toEqual(['EcoRI'])
  })

  it('does not treat zero placements as an all-or-none failure', () => {
    const expected = new Map([
      ['AclI', 3],
      ['EcoRI', 1],
    ])
    // Placer omitted AclI entirely — showing none is valid; do not drop EcoRI or flag AclI.
    const placed = [callout('EcoRI', 50, 0)]
    const { callouts, droppedEnzymes } = enforceAllOrNoneEnzymeCallouts(placed, expected)
    expect(droppedEnzymes).toEqual([])
    expect(callouts.map((c) => c.site.enzyme.name)).toEqual(['EcoRI'])
  })

  it('scopes all-or-none expectations to layout input enzymes only', () => {
    // Global budget may include AclI, but this layout input only has EcoRI.
    const layoutSites = [site('EcoRI', 50)]
    const expected = expectedEnzymeSiteCounts(layoutSites)
    expect(expected.has('AclI')).toBe(false)
    expect(expected.get('EcoRI')).toBe(1)

    const placed = [callout('EcoRI', 50, 0)]
    const { callouts, droppedEnzymes } = enforceAllOrNoneEnzymeCallouts(placed, expected)
    expect(droppedEnzymes).toEqual([])
    expect(callouts).toHaveLength(1)
  })

  it('expands merged enzyme names when counting expectations', () => {
    const merged = site('AclI, EcoRI', 10)
    merged.match = '__enzyme_callout__'
    const expected = expectedEnzymeSiteCounts([merged, site('AclI', 100)])
    expect(expected.get('AclI')).toBe(2)
    expect(expected.get('EcoRI')).toBe(1)
  })
})
