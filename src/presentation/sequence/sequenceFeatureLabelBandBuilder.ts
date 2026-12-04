import { reserveSequenceFeatureLabelBands, type SkylineBandItem } from '../../domain/sequencePaneTranslationLayout'
import { isOrfFeature } from '../../domain/orfPrediction'
import { featureDisplayName } from '../map/mapPrimitives'
import type { assignSequencePaneRowFeatureLanes } from './sequenceRenderingHelpers'

export function createSequenceFeatureLabelBandBuilder(
  labelsVisible: boolean,
  visibleRange: { start: number; end: number },
  baseStepPx: number,
  extraHeightPx: number,
) {
  return (
    bands: SkylineBandItem[],
    rowFeatures: ReturnType<typeof assignSequencePaneRowFeatureLanes>,
    featureToGroupId: Map<string, string>,
    rowStart: number,
    rowEnd: number,
  ) => {
    if (!labelsVisible) return bands
    return reserveSequenceFeatureLabelBands(
      bands,
      rowFeatures.filter((segment) => !segment.isInFrameExtension && !isOrfFeature(segment.feature))
        .map((segment) => ({
          bandId: featureToGroupId.has(segment.feature.id) ? `tg:${featureToGroupId.get(segment.feature.id)}` : segment.segmentId,
          deferBand: !featureToGroupId.has(segment.feature.id),
          featureId: segment.feature.id,
          start: segment.start,
          end: segment.end,
          label: featureDisplayName(segment.feature),
        })),
      Math.max(rowStart, visibleRange.start),
      Math.min(rowEnd, visibleRange.end),
      baseStepPx,
      extraHeightPx,
    )
  }
}
