import type { EnzymeCalloutLayoutInput } from './mapLayout'
export type Item = { site: EnzymeCalloutLayoutInput['sites'][number]; index: number; label: string; width: number; height: number; side: 'left' | 'right'; angle: number; siteAngle: number; idealY: number; y: number }
export type PolarShoulders = { upper: number; lower: number }
export type CurveHalfWidths = { left: number; right: number }
export type PoleHeights = { upper: number; lower: number }
export type ConceptLayoutInput = EnzymeCalloutLayoutInput & { overflowLabelGap?: number }
