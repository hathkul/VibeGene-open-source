import { describe, expect, it } from 'vitest'
import { packSequenceRowFeatureAndReversePrimerBands, reserveSequenceFeatureLabelBands } from './sequencePaneTranslationLayout'

describe('sequence feature label spacing', () => {
  it('reserves a short feature label against translations, features and reverse primers', () => {
    const bands = reserveSequenceFeatureLabelBands([
      { id: 'short', ranges: [{ start: 10, end: 12 }], height: 20 },
      { id: 'translation', ranges: [{ start: 15, end: 50 }], height: 45 },
      { id: 'feature', ranges: [{ start: 45, end: 60 }], height: 20 },
    ], [{ bandId: 'short', featureId: 'short', start: 10, end: 12, label: 'A very long feature name' }], 0, 100, 10, 16)
    const layout = packSequenceRowFeatureAndReversePrimerBands(bands, [{ id: 'primer', start: 15, end: 20, height: 20 }])
    const shortTop = layout.featureTopPxById.get('short')!
    const translationTop = layout.featureTopPxById.get('translation')!
    expect(translationTop >= shortTop + 36 || shortTop >= translationTop + 45).toBe(true)
    expect(layout.reversePrimerTopPxById.get('primer')!).toBeGreaterThanOrEqual(shortTop + 36)
  })

  it('does not add space for a label that fits inside a feature', () => {
    const bands = [{ id: 'long', ranges: [{ start: 0, end: 100 }], height: 20 }]
    expect(reserveSequenceFeatureLabelBands(bands, [{ bandId: 'long', featureId: 'long', start: 0, end: 100, label: 'gene' }], 0, 100, 10, 16)).toEqual(bands)
  })

  it('packs short labeled features below overlapping translations and ordinary features', () => {
    const bands = reserveSequenceFeatureLabelBands([
      { id: 'short', ranges: [{ start: 10, end: 12 }], height: 20 },
      { id: 'translation', ranges: [{ start: 15, end: 50 }], height: 45, priority: -1000 },
      { id: 'feature', ranges: [{ start: 15, end: 50 }], height: 20 },
    ], [{ bandId: 'short', featureId: 'short', start: 10, end: 12, label: 'A very long feature name', deferBand: true }], 0, 100, 10, 16)
    const layout = packSequenceRowFeatureAndReversePrimerBands(bands, [])
    expect(layout.featureTopPxById.get('translation')).toBe(0)
    expect(layout.featureTopPxById.get('feature')).toBe(45)
    expect(layout.featureTopPxById.get('short')).toBe(65)
  })

  it('does not defer a translation group that has a short feature label', () => {
    const bands = reserveSequenceFeatureLabelBands([
      { id: 'tg:cds', ranges: [{ start: 10, end: 12 }], height: 45 },
    ], [{ bandId: 'tg:cds', featureId: 'cds', start: 10, end: 12, label: 'A very long feature name' }], 0, 100, 10, 16)
    expect(bands[0]!.packingPhase ?? 0).toBe(0)
  })
})
