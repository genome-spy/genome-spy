# Replace persistent layout measurements (#511)

The base is `f01b42e2e`. The restart brief and journal are on
`codex/layout-measurement-transitions`. The prototype checkpoints `1de8698b7`,
`68ef3896b`, and `440651343` record the original cutover, correctness and
performance fixes, and consolidation.

## Contract and ownership

Core keeps the current sizing grammar, flex and overhang calculations, distinct
content and viewport demands, full arrangement, and the completed
`LayoutResult`. App sample grouping, filtering, and chrome continue to
participate through their existing views. Allocated coordinates and presentation
retain their existing ownership. Numeric geometry, reorder animation, drag and
drop, renderer refactors, and incremental arrangement are out of scope.

- `createLayoutResult` owns the synchronous arrangement measurement scope.
  `calculateCanvasSize` shares a separate scope for its demand reads, including
  initial sizing. A direct aggregate query starts a scope when it has none. Keep
  memoized values only until the scope ends and release them on errors. Canvas
  settling keeps the existing pass bound and publishes only the completed result
  for the final canvas size.
- Read authored inputs, effective visibility, membership, mapping and guide
  state directly in the existing View, GridView, FacetView and App sizing
  methods. Share repeated aggregate reads within each scope. Refresh the scope
  when arrangement changes canonical inputs, including aspect ratio before
  nested layout reads, Surround growth before its own overhang comparison, guide
  wrapping and extent, facet membership, and reactive sizing publications. Keep
  cache resets local to the synchronous scope and delete the persistent size
  namespace and ancestor walks.
- Bind scalar and step expressions through the existing factory and direct
  SampleGroupView setup. Install mapping subscriptions after guide and scale
  preparation. Read effective demand at the existing runtime's late publication
  boundary, after streaming and domain jobs and before immediate draw effects.
  Retain the previous demand only for scheduling. A direct size read must see
  current inputs without swallowing a pending reflow. Defer scalar validation
  until measurement, skip invisible branches, refresh the scheduling baseline
  after hidden changes, and cancel queued work on disposal. Internal demand
  changes still request reflow in a fixed viewport.
- Preserve App's location and scrolling behavior by taking summary height from
  arrangement for render-frame consumers. Check the initial preparation read and
  inline grouping updates. A render frame must avoid remeasuring summary demand.
- At the browser export entry points, drain synchronous propagation and settle
  pending reflow before capturing default dimensions. The base reproduces a 100
  px SVG viewBox with 120 px content and a 100 px raster surface after changing
  width to 120 px and exporting before the next frame. Preserve the existing
  screen restoration after export.

The separate desired and arranged sizes in WPF fit GenomeSpy's existing
boundary. Flutter illustrates bounded tree work for nested layout, but its
constraint-driven single pass and persistent dirty-layout paths would replace
settling behavior and ownership outside this change. A graph of computed demands
would add permanent dependencies to guide and layout feedback, and memoizing
only individual reads repeats subtree work, as the first prototype benchmarks
showed.
[WPF layout](https://learn.microsoft.com/dotnet/desktop/wpf/advanced/layout)
[Inside Flutter](https://docs.flutter.dev/resources/inside-flutter)

## Implementation and verification

One coherent milestone, tentatively
`refactor(layout): scope measurement to synchronous layout work`.

- Replace the complete Core and App cache and invalidation path. Retain the
  current guide settling bounds and arrangement calls. Update the Core
  architecture notes to reflect the new lifetime. Record the immediate export
  fix in a Core patch changeset. Public specification documentation and
  migration are unaffected.
- Carry forward representative nested concat and Surround, facet, fixed
  scrollable viewport, guide wrap, aspect-ratio, font and subtree replacement
  checks. Cover hidden activation and changes while hidden, positional and
  offset mapping, changes canceled across streaming jobs, reflow before
  immediate draw, disposed observers, directly created App views, and App
  grouping and filtering. Verify default SVG and raster dimensions at the public
  browser-host boundary.
- Run the journal's fixed and changing 384-track nested workloads on the base
  and finished checkout. Both use a 350×1200 layout, 130 warmups, and seven
  batches of 45 iterations. The changing run includes propagation and
  arrangement after alternating the shared track height between 15 and 16.
  Record batch medians and environment. Investigate any substantial fixed-input
  regression and compare changing-input cost before accepting the design.
- Count added and deleted non-comment production JavaScript across Core and App
  against the base, excluding tests and declarations. Require a net reduction
  after regressions are fixed. Run relevant Core and App tests, static checks,
  and release verification before delivery.

## Restart verification

### Nested layout benchmarks

The two scripts from the prototype journal ran on Apple M5 (arm64) with Node
26.8.1. Each workload used three paired runs with alternating checkout order,
130 warmups, and seven batches of 45 iterations per checkout per run. Times are
medians across the 21 batch averages. The fixed-input run measures complete
arrangement into a 350×1200 canvas rectangle. The changing-input run includes
propagation from alternating the shared height of all 384 tracks.

| Workload        | Base (ms) | Restart (ms) | Change |
| --------------- | --------: | -----------: | -----: |
| Fixed inputs    |      0.82 |         1.08 | +31.7% |
| Changing inputs |      1.81 |         1.34 | −26.0% |

The fixed-input cost increases by 0.26 ms per arrangement on this fixture. Profiling found
time in rebuilding directional measurements and their flex inputs. Sharing flex
slots across sizing and arrangement reduced repeated allocation. Experiments
with memoizing leaf sizes and individual padded overhangs gave no consistent
fixed-input improvement, so the final scope shares container aggregates and flex
slots. The benchmark excludes canvas CSS sizing, frame rendering, and
asynchronous source loading.

### Shared sizing parameter propagation

Final review found that a shared sizing parameter can queue a demand check for
every view. The runtime scanned the remaining queue for each dispatch. It now
reuses a stable traversal in rank order, rebuilding it when a job is added or
reranked. Regression tests cover cancellation during a flush, newly queued
work, and prerequisite ordering.

A separate headless benchmark alternated one height parameter between 15 and
16 across flat sibling tracks. The medians below are propagation times from
three runs per revision, with 30 warmup and 25 measured iterations per track
count. The initial draft was `da26bddcb`.

| Sibling tracks | Base (ms) | Initial draft (ms) | Reviewed draft (ms) |
| -------------: | --------: | -----------------: | ------------------: |
|            384 |      0.04 |               0.35 |                0.11 |
|          1,200 |      0.13 |               3.34 |                0.35 |
|          3,600 |      0.40 |              27.99 |                1.66 |

At 3,600 tracks, median propagation plus full arrangement took 10.99 ms on the
base, 40.73 ms on the initial draft, and 12.73 ms after the review fix.

### Browser benchmarks

Three paired runs in headless Chrome 158 used WebGL on Apple M5, with a 1200×660
canvas and device pixel ratio 1. The table reports median arrangement time after
sizing defaults were narrowed to the scoped `config.view` section.

| Example and workload                     | Base (ms) | Restart (ms) |
| ---------------------------------------- | --------: | -----------: |
| GenomeSpy paper, fixed inputs            |     0.204 |        0.269 |
| GenomeSpy paper, group by patient        |      1.05 |         1.00 |
| BPReveal PISA, fixed inputs              |     0.120 |        0.122 |
| BPReveal PISA, resize                    |      0.90 |         0.70 |
| BPReveal PISA, toggle accessibility      |      0.80 |         0.90 |
| MCCA, fixed inputs                       |     0.867 |        0.947 |
| MCCA, group by cancer type               |      2.65 |         2.40 |
| Core scrollable facets, resize           |      1.20 |         1.20 |
| Core scrollable facets, change row count |      1.90 |         1.85 |

PISA wheel zoom, App closeup scrolling, and wheel and thumb scrolling in the
Core facet viewport each ran with zero layout passes. A variant of
`sine_offsets_scrollable.json` alternated between 64 and 48 facets inside the
same 640 px viewport. Each change updated content height and triggered one full
layout on both commits.

### Production lines

The diff adds 250 and removes 253 non-comment production JavaScript lines across
Core and App, excluding tests and declarations. The net change is three fewer
lines.

### Regression checks

The final implementation passed all 6,001 Vitest tests. The 10 focused Chromium
checks for aspect-ratio resizing, facet updates, and vector and raster export
passed on Canvas2D, WebGL, and WebGPU where parameterized. Workspace TypeScript,
repository lint, and release checks passed. The immediate-export fix is recorded
in a Core patch changeset.

The final canvas, facet, and overhang simplifications passed 333 focused tests.
