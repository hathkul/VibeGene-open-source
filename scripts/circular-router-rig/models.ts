export type LabelKind = 'site' | 'feature' | 'primer'
export type ModelLabel = {
  /** Clockwise turns from 12 o'clock. */
  turn: number
  width: number
  height: number
  kind: LabelKind
}

export type LabelModel = {
  id: string
  name: string
  profile: 'synthetic' | 'stock-compact' | 'stock-dense'
  labels: ModelLabel[]
  sourceLabelCount?: number
}

export type LabelCorpus = {
  version: 1
  models: LabelModel[]
  stock?: { discovered: number; circular: number; nonCircular: number; unreadable: number; truncatedProfiles: number }
}

export function syntheticCorpus(): LabelCorpus {
  const around = (count: number, start = 0, span = 1) =>
    Array.from({ length: count }, (_, i) => start + (i + 0.5) * span / count)
  const model = (id: string, name: string, turns: number[], wide = false): LabelModel => ({
    id, name, profile: 'synthetic',
    labels: turns.map((turn, i) => ({
      turn: (turn + 1) % 1,
      width: i % 7 === 0 && wide ? 170 : 58 + (i % 5) * 14,
      height: i % 9 === 0 ? 22 : 16,
      kind: i % 9 === 0 ? 'feature' : i % 4 === 0 ? 'primer' : 'site',
    })),
  })
  return {
    version: 1,
    models: [
      model('uniform-sparse', 'Sparse and even', around(20)),
      model('uniform-dense', 'Dense and even', around(100)),
      model('top-fan', 'Cluster just left of 12', [...around(20), ...around(18, 0.90, 0.09)], true),
      model('opposite-poles', 'Competing 12 and 6 clusters', [...around(26, 0.96, 0.08), ...around(44, 0.44, 0.12), ...around(12)], true),
      model('one-sided', 'Heavy 9 o’clock side', [...around(51, 0.52, 0.42), ...around(8, 0.02, 0.42)], true),
      model('coincident', 'Shared anchor and mixed widths', [...around(18), ...Array<number>(14).fill(0.935)], true),
    ],
  }
}
