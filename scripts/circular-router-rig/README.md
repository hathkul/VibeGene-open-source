# Circular map application benchmark

The benchmark renders the production `PlasmidMap` component and measures the circular router, feature layout, and the final SVG.

```sh
ROUTER_BENCH_STOCK="/path/to/Stock vectors" ROUTER_BENCH_LABEL=before npm run router:app-bench
# change the router, then
ROUTER_BENCH_STOCK="/path/to/Stock vectors" ROUTER_BENCH_LABEL=after npm run router:app-bench
npm run router:app-bench:compare -- \
  .cache/circular-router-rig/app-bench/before.json \
  .cache/circular-router-rig/app-bench/after.json
```

Each run renders a deterministic sample of circular stock records with cold layout caches and writes `<label>.csv` and `<label>.json` under `.cache/circular-router-rig/app-bench`.

| Variable | Meaning |
| --- | --- |
| `ROUTER_BENCH_STOCK` | Directory of `.dna` files, read recursively. Default is `Stock vectors`. |
| `ROUTER_BENCH_LIMIT` | Number of circular records sampled at a fixed stride. Default is 40. Changing it changes which records are sampled, so compare runs with the same limit. |
| `ROUTER_BENCH_VIEWPORTS` | Stage sizes in pixels. Default is `1100x800,1440x900,780x560`. |
| `ROUTER_BENCH_PROFILES` | Enzyme sets from display settings. Default is `unique-six-plus,unique-dual,six-plus`: the application default, a denser set, and a set that usually needs scrolling. |
| `ROUTER_BENCH_LABEL` | Output file name. Default is `run`. |
| `ROUTER_BENCH_OUT` | Output directory. |
| `ROUTER_BENCH_MODELS` | Comma-separated sample ordinals such as `stock-005,stock-039` to render only those records. Ordinals depend on `ROUTER_BENCH_LIMIT`. |
| `ROUTER_BENCH_TRACE` | Set to `1` to turn on the map's `routerDebug` and `routerProfile` flags and write every `[router]` console line, including radius and layout timings, to `<label>-trace.jsonl`. Timings from a traced run are not comparable. |
| `ROUTER_BENCH_SVG` | Set to `1` to also write each rendered map as SVG for visual inspection. These contain construct names, so keep them local. |

Per map, the CSV records:

- `routerMs` and `routerCalls`: time and number of top-level calls into the elliptic router during the render. `renderMs` adds React and jsdom overhead, which is roughly constant.
- `status`: the map's `data-router-selection-status` (`valid-fit`, `valid-overflow`, or a fallback).
- `ringFill`: ring diameter divided by the shorter viewport side. `verticalFill`: drawn content height divided by viewport height. `overflowY` and `overflowX`: scroll distance in pixels.
- `bendMedian`, `bendP90`, `bendMax`, `bendOver60`: leader bend measured from the drawn polylines as deviation from a straight line, so 0° is a straight leader.
- `geometry`: a hash of every drawn leader rounded to 0.01 px. The compare script counts maps whose hash is unchanged, which is how to confirm that a performance change did not move any label.

The compare script reports the mean post-route fill scale, how many maps are enlarged by more than 10% after routing, and how many were rebuilt natively at the drawn size, so a run that draws a small route and scales it up is visible next to the fit counts. It also reports how each run behaves as the stage grows. For every record and enzyme set it takes each pair of viewports where one is at least as wide and as tall as the other, and counts the steps where the larger stage loses a valid fit, bends leaders more than 5° further, or draws a smaller ring. A layout that fits a small stage also fits a larger one, so these counts should be low. Steps that start from a valid fit are listed separately, because a map that scrolls has room for straighter leaders than the same map fitted into a larger stage.

jsdom has no canvas, so label widths come from the per-character estimate and timings come from Node rather than a WebView. Use the numbers for paired before/after comparison on the same machine, not as absolute application timings.

## Corpus and measurement

The stock importer reads circular DNA records recursively. Each eligible record produces a compact profile with unique cut sites and a dense profile with sites from enzymes that cut one to three times. Both profiles use a deterministic nonredundant commercial catalog with at least six specified recognition bases, plus visible short features and stored visible primer bindings. Above the configured cap, the importer samples evenly from the sorted angular order. That cap limits runtime and can reduce local cluster density. The report records the number of capped profiles and accounts for linear, other non-circular, and unreadable records.

Models store only anonymous IDs, normalized clockwise angles, label box sizes, and kinds. Names, nucleotide strings, recognition sequences, primer strings, construct lengths, and source file paths stay out of the generated files. Stock profiles share an anonymous ordinal for the paired compact and dense views. Generated output is ignored by Git.

Curve trials use the existing production label packer with the requested ring and envelope held fixed. The ordered fan is an experimental opt-in that packs labels along their selected curve in angular order. The default A/B gallery compares balanced placement (A) with ordered placement (B) using the same curve, ring, dimensions, and model. This rig isolates outside-callout geometry. Full application rendering adds feature tracks, fonts, title reservation, viewport translation, and document-specific label selection; rig experiments do not change production routing defaults.

Read **valid rate** and **fit rate** first. A valid trial places every label and passes geometric checks for ring clearance, label overlap, and leader conflicts. A fit also stays within the nominal canvas. The second group of metrics describes bend deficit below 120°, leader lengths, distance from the label box to the ring, and required scroll. Corpus averages are calculated over valid routes, so compare coverage before interpreting averages. The CSV preserves all model/configuration pairs for matched comparisons. Keep a subset of stock cases or a new synthetic family aside when tuning defaults.
