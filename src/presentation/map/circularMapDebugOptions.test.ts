import { describe, expect, it } from 'vitest'
import { parseCircularMapDebugOptions, resolveConceptRouterSettings } from './circularMapDebugOptions'

describe('parseCircularMapDebugOptions', () => {
  it('keeps diagnostics opt-in', () => {
    expect(parseCircularMapDebugOptions('')).toMatchObject({
      routerProfileEnabled: false,
      conceptMaxLeaderTurnDegrees: 75,
      conceptRingRadiusOffsetPx: 0,
      conceptRingCenterOffsetX: 0,
      conceptRingCenterOffsetY: 0,
      conceptMinRingGapPx: 30,
      conceptStage: 'curveNarrowed',
    })
  })

  it('parses router flags', () => {
    expect(parseCircularMapDebugOptions('?routerProfile=1')).toMatchObject({
      routerProfileEnabled: true,
    })
  })

  it('keeps saved visual controls and fills unspecified controls from defaults', () => {
    expect(resolveConceptRouterSettings(parseCircularMapDebugOptions(''), {
      minGap: 36, ringOffset: -24, centerOffsetY: 7, bendBalance: 'median',
    })).toMatchObject({
      maxTurn: 75, minGap: 36, ringOffset: -24, centerOffsetX: 0, centerOffsetY: 7, bendBalance: 'median',
    })
  })

  it('parses concept stage and geometric controls in the documented convention', () => {
    expect(parseCircularMapDebugOptions('?router=concept&conceptMaxTurn=100&conceptRingOffset=-24&conceptRingCenterOffsetX=-4&conceptRingCenterOffsetY=11&conceptMinRingGap=7&conceptPolarShoulderInsetPercent=8.5&conceptStage=ringSolved')).toMatchObject({
      conceptMaxLeaderTurnDegrees: 100,
      conceptRingRadiusOffsetPx: -24,
      conceptRingCenterOffsetX: -4,
      conceptRingCenterOffsetY: 11,
      conceptMinRingGapPx: 7,
      conceptPolarShoulderInsetPercent: 8.5,
      conceptStage: 'ringSolved',
    })
  })
})
