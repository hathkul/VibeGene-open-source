// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultEnzymePreferences } from '../../domain/enzymePreferences'
import { cloneFixture } from '../../domain/fixtures'
import { defaultFeatureTranslationOptions } from '../../domain/geneticCode'
import { buildPrimerFrameDisplay } from '../../domain/primerSequenceLayout'
import type { PrimerBindingLayout } from '../../domain/types'
import { themeFixturePalette } from '../../test-support/themeFixturePalette'
import { defaultDisplaySettings } from './sequenceShared'
import { SequenceRows } from './SequenceRows'

function translatedRecord() {
  const fixture = cloneFixture()
  return { ...fixture, topology: 'linear' as const, sequence: 'ATGTGGTAC', features: [{
    id: 'cds', name: 'translated feature', type: 'CDS', color: themeFixturePalette.bluePrimary,
    locations: [{ start: 0, end: 9, strand: 'forward' as const }], translateInSequenceView: true,
    translation: defaultFeatureTranslationOptions(1),
  }], primers: [] }
}

describe('SequenceRows feature label layout', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals() })

  it('keeps the on-body label of a short feature inside its aligned frame', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const record = {
      ...translatedRecord(),
      sequence: 'ACGTACGTACGT',
      features: [{
        id: 'short',
        name: 'XmaI',
        type: 'misc_feature',
        color: themeFixturePalette.bluePrimary,
        locations: [{ start: 2, end: 8, strand: 'forward' as const }],
      }],
    }
    const layout = {
      templateLength: record.sequence.length,
      anchorInsertionCounts: new Map([[1, 2]]),
      insertionPrefixByTemplate: new Uint32Array([0, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]),
    }
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(
      <SequenceRows
        record={record} motifHits={[]} restrictionSites={[]} primerFrameDisplays={[]} annotationFeatures={record.features}
        displaySettings={defaultDisplaySettings} enzymePreferences={defaultEnzymePreferences}
        hoveredRestrictionSiteKey={null} cutStrandSelection={null}
        selectedRange={null} selectedFeatureId={null} selectedPrimerId={null} layoutActive
        horizontalMode horizontalRenderFullSequence alignmentMergedLayout={layout}
        onFeatureSelect={vi.fn()} onFeatureEdit={vi.fn()} onPrimerSelect={vi.fn()} onRestrictionSelect={vi.fn()}
        onRestrictionHover={vi.fn()} onRangeSelect={vi.fn()} onPrimerEdit={vi.fn()} onEnzymeInfo={vi.fn()}
      />,
    ))

    const frame = host.querySelector<SVGSVGElement>('.sequence-feature-body-frame')
    const label = host.querySelector<HTMLElement>('.sequence-feature-floating-label:not(.is-below)')
    expect(label?.textContent).toBe('XmaI')
    expect(parseFloat(frame?.style.left ?? '')).toBe(68)
    expect(parseFloat(label?.style.left ?? '')).toBeCloseTo(81.8)
  })

  it('reserves row height for labels below feature bodies without primers', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const record = {
      ...translatedRecord(), sequence: 'A'.repeat(100),
      features: [{ id: 'short', name: 'A long feature label', type: 'misc_feature', color: themeFixturePalette.bluePrimary, locations: [{ start: 10, end: 12, strand: 'forward' as const }] }],
    }
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(
      <SequenceRows
        record={record} motifHits={[]} restrictionSites={[]} primerFrameDisplays={[]} annotationFeatures={record.features}
        displaySettings={{ ...defaultDisplaySettings, enzymes: { ...defaultDisplaySettings.enzymes, visible: false } }}
        enzymePreferences={defaultEnzymePreferences} hoveredRestrictionSiteKey={null} cutStrandSelection={null}
        selectedRange={null} selectedFeatureId={null} selectedPrimerId={null} layoutActive
        onFeatureSelect={vi.fn()} onFeatureEdit={vi.fn()} onPrimerSelect={vi.fn()}
        onRestrictionSelect={vi.fn()} onRestrictionHover={vi.fn()} onRangeSelect={vi.fn()}
        onPrimerEdit={vi.fn()} onEnzymeInfo={vi.fn()}
      />,
    ))
    const label = host.querySelector<HTMLElement>('.sequence-feature-floating-label.is-below')!
    expect(label).not.toBeNull()
    const top = parseFloat(label.style.getPropertyValue('--feature-lane-top'))
    const bodyHeight = parseFloat(label.style.getPropertyValue('--feature-body-height'))
    const level = Number(label.style.getPropertyValue('--below-level'))
    const labelBottom = top + 1 + bodyHeight + 2 + level * 12 + 13.2
    const featureLane = label.closest<HTMLElement>('.sequence-feature-lane')!
    expect(parseFloat(featureLane.style.height)).toBeGreaterThanOrEqual(labelBottom)
  })

  it('keeps a short feature label clear of a neighboring translation', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const record = {
      ...translatedRecord(), sequence: 'ATG'.repeat(40),
      features: [
        { id: 'short', name: 'A very long feature name', type: 'misc_feature', color: themeFixturePalette.bluePrimary, locations: [{ start: 2, end: 4, strand: 'forward' as const }] },
        { id: 'cds', name: 'CDS', type: 'CDS', color: themeFixturePalette.bluePrimary, locations: [{ start: 9, end: 90, strand: 'forward' as const }], translateInSequenceView: true, translation: defaultFeatureTranslationOptions(1) },
      ],
    }
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(
      <SequenceRows record={record} motifHits={[]} restrictionSites={[]} primerFrameDisplays={[]} annotationFeatures={record.features}
        displaySettings={{ ...defaultDisplaySettings, enzymes: { ...defaultDisplaySettings.enzymes, visible: false } }}
        enzymePreferences={defaultEnzymePreferences} hoveredRestrictionSiteKey={null} cutStrandSelection={null}
        selectedRange={null} selectedFeatureId={null} selectedPrimerId={null} layoutActive
        onFeatureSelect={vi.fn()} onFeatureEdit={vi.fn()} onPrimerSelect={vi.fn()} onRestrictionSelect={vi.fn()}
        onRestrictionHover={vi.fn()} onRangeSelect={vi.fn()} onPrimerEdit={vi.fn()} onEnzymeInfo={vi.fn()} />,
    ))
    const label = [...host.querySelectorAll<HTMLElement>('.sequence-feature-floating-label.is-below')].find((item) => item.textContent === 'A very long feature name')!
    const translation = host.querySelector<HTMLElement>('.sequence-translation-block')!
    expect(label).toBeTruthy()
    expect(translation).toBeTruthy()
    const labelTop = parseFloat(label.style.getPropertyValue('--feature-lane-top')) + 3 + parseFloat(label.style.getPropertyValue('--feature-body-height'))
    const translationTop = parseFloat(translation.style.top)
    expect(labelTop).toBeGreaterThanOrEqual(translationTop + 38)
  })

  it('keeps raised labels in the top forward primer lane below the row boundary', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const record = { ...translatedRecord(), sequence: 'A'.repeat(100), features: [] }
    const layout: PrimerBindingLayout = {
      strand: 'forward', templateStart: 10, templateEnd: 18,
      components: [{ primerBases: 'TGTGTGTG', templateStart: 10, templateEnd: 18 }],
    }
    const primerFrameDisplays = [0, 1, 2].map((index) => buildPrimerFrameDisplay(
      { id: `p${index}`, name: `VeryLongPrimerNameHere${index}`, sequence: 'TGTGTGTG', color: themeFixturePalette.purple },
      record.sequence, layout,
    ))
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(
      <SequenceRows
        record={record} motifHits={[]} restrictionSites={[]} primerFrameDisplays={primerFrameDisplays}
        annotationFeatures={record.features}
        displaySettings={{ ...defaultDisplaySettings, enzymes: { ...defaultDisplaySettings.enzymes, visible: false }, primers: { ...defaultDisplaySettings.primers, visible: true, sgRnasVisible: false } }}
        enzymePreferences={defaultEnzymePreferences} hoveredRestrictionSiteKey={null} cutStrandSelection={null}
        selectedRange={null} selectedFeatureId={null} selectedPrimerId={null} layoutActive
        onFeatureSelect={vi.fn()} onFeatureEdit={vi.fn()} onPrimerSelect={vi.fn()}
        onRestrictionSelect={vi.fn()} onRestrictionHover={vi.fn()} onRangeSelect={vi.fn()}
        onPrimerEdit={vi.fn()} onEnzymeInfo={vi.fn()}
      />,
    ))
    const frames = [...host.querySelectorAll<SVGGElement>('.sequence-primer-overlay-forward .sequence-primer-frame')]
    expect(frames).toHaveLength(3)
    for (const frame of frames) {
      const label = frame.querySelector<SVGRectElement>('.sequence-primer-name-background')!
      const offset = Number(frame.getAttribute('transform')?.match(/translate\(0, ([\d.]+)\)/)?.[1] ?? 0)
      expect(Number(label.getAttribute('y')) + offset).toBeGreaterThanOrEqual(4)
    }
  })
})
