import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { enzymeNameAtCharIndex, enzymeNamesFromLabel } from '../../domain/enzymeLabel'
import { MapCalloutLabelContent, SelectedMapCalloutLabel } from './mapComponents'
import { circularLeaderFacingTextInset, circularLeaderVerticalInkNudge, enzymeCalloutMatchesHover, featureCalloutBodyJoin, featureCalloutPaintBounds, featureCalloutPaintJoin, mapCalloutBadgeCornerRadius, mapCalloutLabelParts, mapCalloutLabelWidth, mapCalloutTextOriginX } from './mapCalloutLabel'

describe('map callout coordinates', () => {
  it('reduces feature badge padding without moving the router box, text center, or leader contact', () => {
    const normal = featureCalloutPaintBounds(100, 128, 14)
    expect(normal).toEqual({ top: 103, bottom: 125 })
    expect((normal.top + normal.bottom) / 2).toBe(114)
    expect(mapCalloutBadgeCornerRadius(normal.top, normal.bottom, normal.top)).toBe(0)
    expect(featureCalloutPaintBounds(100, 115, 14)).toEqual({ top: 100, bottom: 115 })
  })

  it('continues an enzyme-style feature leader in to the feature rim', () => {
    const join = featureCalloutBodyJoin({ x: 0, y: 0 }, { x: 470, y: 0 }, { x: 490, y: 0 }, 438)
    expect(join.x).toBeCloseTo(438)
    expect(join.y).toBeCloseTo(0)
    const clamped = featureCalloutBodyJoin({ x: 0, y: 0 }, { x: 470, y: 0 }, { x: 400, y: 0 }, 438)
    expect(clamped.x).toBeCloseTo(399)
  })

  it('meets a shallow feature leader on the side and a steep one along the top or bottom', () => {
    const box = { left: 180, right: 280, top: 240, bottom: 260 }
    const shallow = featureCalloutPaintJoin(box, { x: 360, y: 262 }, 12)
    expect(shallow.x).toBe(280)
    expect(shallow.y).toBeGreaterThan(246)
    expect(shallow.y).toBeLessThan(254)

    const rising = featureCalloutPaintJoin(box, { x: 40, y: 290 }, 12)
    expect(rising.x).toBe(180)
    expect(rising.y).toBeGreaterThan(250)
    expect(rising.y).toBeLessThan(rising.bottom)

    const steep = featureCalloutPaintJoin(box, { x: 250, y: 400 }, 12, 8)
    expect(steep.y).toBe(steep.bottom)
    expect(steep.x).toBeLessThan(274)
    expect(steep.x).toBeGreaterThan(box.left)
  })
  it('keeps 3px between a leader tip and the glyph from the side and from above or below', () => {
    expect(circularLeaderFacingTextInset(6, 10, 0)).toBe(3)
    expect(circularLeaderFacingTextInset(6, 10, 3)).toBe(3)
    expect(circularLeaderFacingTextInset(6, 0, 10)).toBe(6)
    expect(circularLeaderFacingTextInset(6, 2, 10)).toBeCloseTo(3 + 3 * 0.8)
    expect(circularLeaderFacingTextInset(0, 10, 0)).toBe(0)
    expect(circularLeaderVerticalInkNudge(10, 0)).toBe(0)
    expect(circularLeaderVerticalInkNudge(0, 10)).toBe(2.5)
    expect(circularLeaderVerticalInkNudge(0, -10)).toBe(-2.5)
    expect(circularLeaderVerticalInkNudge(10, 5)).toBe(1.25)
  })

  it('adds the label-to-leader gap outward on either side of a circular map', () => {
    expect(mapCalloutTextOriginX(100, 'start', 6)).toBe(106)
    expect(mapCalloutTextOriginX(100, 'end', 6)).toBe(94)
    expect(mapCalloutTextOriginX(100, 'start', -2)).toBe(100)
  })

  it.each([
    ['enzyme', 'EcoRI (123)', '(123)', 'EcoRI'],
    ['primer', '(1,234 .. 1,260) Primer+', '(1,234 .. 1,260)', 'Primer+'],
  ] as const)('places %s coordinates away from the leader with a wider gap', (kind, label, coordinate, name) => {
    const left = mapCalloutLabelParts(label, kind, 'end')
    const right = mapCalloutLabelParts(label, kind, 'start')
    expect(left.text).toBe(`${coordinate}\u00a0\u00a0\u00a0${name}`)
    expect(right.text).toBe(`${name}\u00a0\u00a0\u00a0${coordinate}`)
    const html = renderToStaticMarkup(<MapCalloutLabelContent label={label} kind={kind} anchor="end" />)
    expect(html).toContain(`<tspan font-weight="400">${coordinate}</tspan>`)
    expect(mapCalloutLabelWidth(label, kind, (text) => text.length)).toBe(left.text.length)
  })

  it('keeps selected coordinates normal weight and leaves labels without coordinates unchanged', () => {
    const html = renderToStaticMarkup(<SelectedMapCalloutLabel label="EcoRI (123)" mapCalloutKind="enzyme" x={0} y={0} textAnchor="start" fontSize={14} fontWeight={800} />)
    expect(html).toContain('<tspan font-weight="400">(123)</tspan>')
    expect(html).toContain('dominant-baseline="alphabetic"')
    expect(html).toContain('dy="0.35em"')
    expect(mapCalloutLabelParts('EcoRI', 'enzyme', 'end').text).toBe('EcoRI')
  })

  it('aligns selected curved badges to their leader and fits the corner radius to the contact point', () => {
    const endpointX = 100
    const nearPadding = 7 / 1.7
    const html = renderToStaticMarkup(
      <SelectedMapCalloutLabel
        label="EcoRI"
        x={endpointX + nearPadding}
        y={100}
        textAnchor="start"
        fontSize={12}
        fontWeight={700}
        leaderFacingPadding={nearPadding}
        leaderConnectorY={107}
      />,
    )
    expect(html).toContain('x="100"')
    expect(html).toContain('rx="3"')
    expect(html).toContain('ry="3"')
  })

  it('preserves merged-enzyme click targets when coordinates lead', () => {
    const label = mapCalloutLabelParts('EcoRI, BamHI (1234)', 'enzyme', 'end').text
    expect(label).toBe(`(${(1234).toLocaleString()})\u00a0\u00a0\u00a0EcoRI, BamHI`)
    expect(enzymeNamesFromLabel(label)).toEqual(['EcoRI', 'BamHI'])
    expect(enzymeNameAtCharIndex(label, label.indexOf('EcoRI'))).toBe('EcoRI')
    expect(enzymeNameAtCharIndex(label, label.indexOf('BamHI'))).toBe('BamHI')
  })

  it('matches complete enzyme names in merged callouts on either side of the map', () => {
    for (const anchor of ['start', 'end']) {
      const label = mapCalloutLabelParts('EagI-HF, NotI (1234)', 'enzyme', anchor).text
      expect(enzymeCalloutMatchesHover(label, 'EagI-HF')).toBe(true)
      expect(enzymeCalloutMatchesHover(label, 'NotI')).toBe(true)
      expect(enzymeCalloutMatchesHover(label, 'EagI')).toBe(false)
      expect(enzymeCalloutMatchesHover(label, null)).toBe(false)
    }
    expect(enzymeCalloutMatchesHover('BclI* (12)', 'BclI')).toBe(true)
  })

  it('resolves enzyme names when coordinates use space grouping', () => {
    const label = '(1\u00a0234)\u00a0\u00a0\u00a0EcoRI, BamHI'
    expect(enzymeNamesFromLabel(label)).toEqual(['EcoRI', 'BamHI'])
    expect(enzymeNameAtCharIndex(label, label.indexOf('EcoRI'))).toBe('EcoRI')
    expect(enzymeNameAtCharIndex(label, label.indexOf('BamHI'))).toBe('BamHI')
  })
})
