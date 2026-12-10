# Remove live layout rectangles

The base is `cb3370ad9` on `master`, including
[#820](https://github.com/genome-spy/genome-spy/pull/820). This follow-up
replaces function-backed rectangles across Core and App. Keep the existing
sizing grammar, width and height parameter updates, canvas settling, full
arrangement, paint order, picking, and export behavior. Keep the same wheel,
scrollbar, and App peek interactions. Animated child reordering, incremental
arrangement, and renderer resource redesign are separate work.

## Decision

**Keep numeric layout bounds and resolve presentation geometry from them.** A
scroll offset changes where already-arranged content is displayed. The viewport
allocation, content dimensions, guide demands, and membership remain valid.
Resolve content positions, viewport clips, and thumb placement for drawing and
hit testing without measuring or arranging views again. Content-size or
membership changes still follow #820's normal full layout path, including
changes inside a fixed viewport.

Subtree-bounded arrangement would help if scrolling ever changes which cells
must be laid out or their sizing inputs. Using it for a translation would repeat
layout work and require replacing part of an ordered `LayoutResult`, including
decorations emitted outside the subtree's content batch. It would also have to
account for shared axes, guide and scale feedback, and input routing. Resolve
the numeric placements first and measure the remaining cost before designing
that boundary.

WPF's render transform demonstrates the separation from layout. Chromium
associates transforms and clips with ordered drawing records, which fits the
need to keep a moving content position and a differently anchored clip distinct.
Use those principles with GenomeSpy's existing result and renderer plans.
[WPF transforms](https://learn.microsoft.com/en-us/dotnet/desktop/wpf/graphics-multimedia/transforms-overview)
·
[Chromium compositor property trees](https://chromium.googlesource.com/chromium/src/+/cdc6e96d91ea85c97e95a15da6ec54a62aed5c61/docs/how_cc_works.md)

## What the PoC established

The local branch `codex/layout-measurement-transitions` contains the source and
`plans/layout-measurement-transitions/journal.md` at `656daf342`.

- `9f620c45e` made static bounds numeric, reused WebGL viewport inputs and
  WebGPU scope storage, and exposed scroll translation through an origin object.
  `440651343` simplified that design. Both retained live inputs inside
  `Rectangle` for translations, clipping, some guides, and App peek. Keep the
  numeric fast path and reuse scratch at renderer boundaries where profiling
  supports it. A mixed numeric/accessor rectangle would leave the ownership
  problem in place.
- The nested scroll test in `9f620c45e` checks that changing an inner offset
  affects its existing placement without arranging again. Port that observable
  contract to a numeric presented-bounds read. The identity of a particular
  rectangle need not be part of the test.
- On 512 synthetic App samples, the journal reports median cumulative WebGL
  render time of 26.8 to 26.15 ms for peek and 23.0 to 20.6 ms for wheel scroll,
  both with zero layout computations. Median frame intervals stayed at 16.7 ms.
  The allocation profiles at `656daf342` still grow with track count for
  Canvas2D, WebGL, and WebGPU. Measure geometry allocations separately from mark
  projection, draw preparation, and picking.
- `03034f36d` shows how a parent-local translation can later interpolate from
  displayed positions to newly settled targets. Leave that consumer out of this
  migration. Carry forward the fixes for nested decorations, consistent pick
  order, and restoring screen bounds around asynchronous export as design
  constraints.

## Ownership and migration

### 1. Move Core scrolling out of rectangle arithmetic

Working commit title is
`refactor(core): resolve scroll positions from settled layout`.

1. In [GridView](../../packages/core/src/view/gridView/gridView.js),
   [FacetView](../../packages/core/src/view/facetView.js), and
   [grid child arrangement](../../packages/core/src/view/gridView/gridChildArrangement.js),
   arrange from numeric content and viewport bounds in a common layout
   coordinate space. Record the scroll scope on each affected occurrence in the
   existing
   [layout recorder](../../packages/core/src/view/layout/layoutResult.js), with
   an implicit static case. Use result-local placement identity since a single
   view or mark may occur in multiple facet cells. Scrollbars retain their
   offset, anchoring, and smoothing state. The recorder owns the association
   between placement and scroll state.
2. Resolve a scope's translation from its parent's translation and the rounded
   local scroll offset. Record each clip in the coordinate space where it is
   anchored and combine x and y limits after resolving those spaces. An inner
   viewport moves with outer content while its own viewport clip stays fixed
   relative to that outer content. Axes move parallel to their scroll direction.
   Keep scrollbar thumbs, viewport chrome, guides, rulers, selections, overlays,
   and facet headers on their current anchors. Audit backgrounds that use
   clipped bounds as their draw rectangle, as clipping an uncut draw can change
   strokes. Preserve directional clipping, the `never` override, empty
   intersections, and z-order.
3. Put the resolver at the completed layout boundary. Evaluate each active
   scroll scope once per presentation update and reuse numeric working storage
   within the result's lifetime. Keep static placements on the direct path.
   WebGL and WebGPU retain their existing plans and resolve geometry when
   consuming them. Canvas2D and SVG resolve geometry during replay. Preserve
   independently moving placements even when their initial coordinates compare
   equal, especially in WebGL's viewport-state deduplication. Offset changes
   reuse mark buffers and the completed arrangement. The renderer owns its own
   draw scratch and resources.
4. Route existing visible-coordinate consumers, including grid and facet hit
   tests, zoom normalization, picking, and public `getRenderedBounds()`, through
   the same resolution rules as drawing. Keep `View.layoutCoords` and
   scale/guide dimension reads on allocated geometry. Honor synchronous reads
   after a scroll update. Normal picking and fallback hit routing must agree on
   the sampled geometry, and a pending asynchronous pick must become stale when
   that geometry changes. Release occurrence associations when a successful
   layout replaces the old result or its owner is disposed.
5. For export, resolve a separate sample using the requested size, DPR, scroll
   position, and clip state. Carry that sample through SVG instance counting,
   vector output, and selective rasterization. Keep durable numeric geometry for
   asynchronous work and preserve the interactive layout and offsets when screen
   rendering resumes. Retain the #820 size-settling regression.

Verify this milestone with the nested viewport case and a composed facet or
Surround with directional axes, clips, and an unaffected sibling. Exercise
start/end anchoring, undersized aligned content, wheel routing at a scroll
limit, thumb drag, and offset changes across resize or facet membership updates.
Check partially visible marks and input routing at a non-integer DPR with
Canvas2D, WebGL, WebGPU, and SVG/raster output using existing test entry points.
Keep App working during this migration. An outer scroll must translate both the
inner viewport and its thumb. Moving the inner scrollbar must leave its own
track anchored.

Before migrating App, compare the Core slice with a few moving scroll scopes and
many static mark placements. Proceed when the same geometry serves drawing and
picking, per-placement scratch allocations are absent after warmup, and
render-plan compilation and frame CPU cost remain comparable to the base.

### 2. Migrate App geometry and delete rectangle accessors

Working commit title is `refactor(layout): remove live rectangle accessors`.

1. Keep [LocationManager](../../packages/app/src/sampleView/locationManager.js)
   as the owner of the row camera and
   [PlacementSource](../../packages/core/src/view/layout/placementSource.js) as
   the existing repeated-facet contract. Publish current numeric row spans,
   summary positions, group backgrounds and strokes, per-sample chrome, and
   scrollbar metrics from that same camera for rendering and input. Update once
   for the current peek/scroll state through the existing frame preparation path
   before its geometry is consumed. Keep sticky summary clamping, clipping, and
   the Core scrollbar smoother. Core consumes the numeric geometry and existing
   sample identity without depending on App's grouping or introducing another
   source of row positions. Grouping and filtering can replace the layout and
   topology normally.
2. Convert remaining dynamic inputs at their owners. Use the existing placement
   path for repeated marks and explicit numeric thumb bounds for scrollbars.
   Resolve legend item positions from their arranged offsets with the containing
   viewport's translation. Replace the immediate renderer's accessor-backed
   facet scratch with numeric scratch local to a synchronous consumer. A
   retained or public rectangle is a stable numeric value, so a caller that
   needs a snapshot never holds borrowed frame storage.
3. Delete `Accessor`, closure fields, pass-through and offset composition,
   accessor overloads, and `flatten()` calls that only materialize a live
   rectangle. Keep plain numeric translation, padding, union/intersection,
   half-open hit testing, and empty/disjoint rectangle semantics. Consolidate
   clipping after it is resolved in the same coordinate space. Update Core's
   layout and rendering architecture notes. Public specs, API signatures, and
   saved App state keep their existing contracts.

Verify grouped App peek open/close, wheel scrolling, thumb drag, sticky summary
overlap, sample labels and y axes, and filtering while scrolled. Verify rendered
and picked sample IDs and confirm the same repeated-facet topology and GPU mark
resources survive geometry-only updates. Retire the migration's compatibility
path with the last accessor caller.

## Acceptance and measurement

- After warmup, scrolling either nested viewport, thumb drag, App wheel/peek,
  and scale pan each perform zero measurement and arrangement passes. A change
  to a fixed viewport's content dimensions or membership still arranges and
  updates the scroll range. Count passes and renderer-plan compilations
  alongside time.
- Use
  [the scrollable sine-facet example](../../examples/core/facet/sine_offsets_scrollable.json),
  a nested two-axis fixture with picking active, and the GenomeSpy paper App
  spec grouped by patient. Include a deterministic 32- and 512-sample App
  fixture from the PoC and repeat BPReveal PISA and MCCA as fixed/resize or
  grouping controls where available. Record paired frame median/p95 and CPU
  time, geometry allocation sites and retained bytes, and per-frame work as the
  number of placements grows. The focused geometry path should avoid allocating
  per placement after warmup. Report total render/pick allocations
  independently. Re-run the fixed and changing 384-track nested workloads to
  catch arrangement regressions.
- Code and regression tests must establish that an earlier numeric rectangle
  never changes after an offset update, while the next presented bounds, clip,
  scrollbar, and pick reflect it. Cover export before the next animation frame
  and while App peek is active. Reuse layout, picking, and structured SVG test
  facilities, then run relevant browser and static checks.
- Count production JavaScript added and deleted against `cb3370ad9`, separating
  removal of rectangle machinery from any new presentation code. The explicit
  frame resolution must pay for its footprint with shared ownership, stable
  semantics, and measured cost. Removing scrolling should remove its scope
  producer and thumb calculation without changing rectangle math or the
  unrelated render plans. Removing App peek should leave Core scroll resolution
  untouched.

## Publication and export boundaries

Sample motion at render and pick entry, before consuming bounds or synchronizing
renderer resources. App's geometry preparation belongs at this boundary while
ordinary view render hooks retain their lifecycle. Explicit picking between
animation frames must use the same presentation sample as hit routing. Keep the
existing asynchronous pick invalidation tied to the geometry it queried.

Store allocated bounds, visible input bounds and draw/cull clips distinctly. The
layout command order remains the topology. Share scope references across
occurrences and apply axis masks after resolving the relevant origins. Prefer
direct numeric scope resolution and reusable scratch before considering a
generic geometry graph or scroll-subtree indexes.

Hybrid SVG can arrange twice at different DPRs. Freeze the export's motion
inputs across those arrangements and restore live view bounds, layout
parameters, and scrollbar state after each synchronous export draw and before
encoding or readback awaits. Test explicit dimensions and DPR by holding the
export pending while scrolling and picking in the interactive view. Measure
App's existing PlacementSource array copies separately from geometry scratch.

## Implementation and benchmark results

The implementation keeps arranged rectangle fields numeric. Changing placements
carry a source or a typed geometry operation. Each paint or input query samples
the needed operations into reusable numeric scratch. Derived operations carry
numeric operands and references to other placements, without per-operation
closures. Capture APIs copy resolved values before asynchronous export work.

The Node 26.8.1 benchmark ran on an Apple M5 with three alternating base and
implementation runs. Each run warmed up for 130 iterations and recorded seven
batches of 45 iterations. Both workloads use 384 tracks in a 350×1200 layout.
The changing-input case alternates one shared height and includes parameter
propagation.

| Workload                         | Base median (ms) | Implementation median (ms) |
| -------------------------------- | ---------------: | -------------------------: |
| Fixed inputs                     |             1.05 |                       0.90 |
| Changing inputs plus propagation |             1.30 |                       1.13 |

The browser pairs used Chrome 158 with Metal-backed WebGL at DPR 1.25, and
included Canvas2D and WebGPU for the nested case. After warmup, each run
recorded 36 rendered and picked frames and then repeated the workload with
Chrome CPU and heap sampling. Each row aggregates two paired runs, except WebGL
with 128 tracks, which used three pairs. Times in the last two columns are
accumulated synchronous render and pick phases across the 36 frames. WebGPU
totals include mark translation and surface rendering.

| Workload                                | Base p95 frame (ms) | Implementation p95 frame (ms) | Base render and pick (ms) | Implementation render and pick (ms) |
| --------------------------------------- | ------------------: | ----------------------------: | ------------------------: | ----------------------------------: |
| Nested scroll, 32 tracks, WebGL         |               18.50 |                         18.45 |                     97.55 |                               39.45 |
| Nested scroll, 128 tracks, WebGL        |               18.00 |                         18.20 |                    126.20 |                               80.80 |
| Nested scroll, 128 tracks, Canvas2D     |               17.65 |                         17.70 |                    124.25 |                               84.35 |
| Nested scroll, 128 tracks, WebGPU       |               18.30 |                         18.10 |                    130.45 |                               78.80 |
| Scrollable sine facets, WebGL           |               17.75 |                         17.90 |                     48.10 |                               62.25 |
| Scroll in App peek, 32 samples          |               17.95 |                         17.50 |                     32.95 |                               31.80 |
| Scroll in App peek, 512 samples         |               17.55 |                         17.80 |                     32.70 |                               38.70 |
| App peek transition, 512 samples        |               18.15 |                         18.05 |                     36.95 |                               33.85 |
| GenomeSpy paper spec grouped by patient |               17.35 |                         17.85 |                     70.70 |                               63.15 |
| BPReveal PISA steady redraw             |               18.35 |                         17.90 |                     19.10 |                               13.55 |

Every sampled interaction pair ran zero arrangement passes and produced matching
pick-hit counts. Frame medians stayed near 16.7 ms. The sine-facet and
512-sample scroll cases recorded higher CPU phase totals despite lower sampled
allocations. The first MCCA run failed to load `samples.parquet` on both
revisions with an undefined `chunks` error. A clean dependency install fixed
loading. In three paired WebGL reruns, median cumulative render and pick time
fell from 53.2 to 39.2 ms across 36 frames. Sampled allocations fell from
12.07 to 8.19 MiB. Both revisions recorded zero arrangements and the same pick
counts in each run.

| Workload                                | Base sampled allocations (MiB) | Implementation sampled allocations (MiB) |
| --------------------------------------- | -----------------------------: | ---------------------------------------: |
| Nested scroll, 128 tracks, WebGL        |                          15.41 |                                    11.65 |
| Nested scroll, 128 tracks, Canvas2D     |                          22.66 |                                    19.46 |
| Nested scroll, 128 tracks, WebGPU       |                          13.18 |                                    13.57 |
| Scrollable sine facets, WebGL           |                          15.29 |                                     9.76 |
| Scroll in App peek, 512 samples         |                           4.75 |                                     4.45 |
| GenomeSpy paper spec grouped by patient |                           6.86 |                                     5.40 |

In the WebGL 128-track case, the baseline sampler attributed 3.02 MiB to
`rectangle.js`, concentrated in `flatten()`. The implementation attributed
roughly 3 KiB to the module. Post-warmup heap size after GC was 16.24 to 16.36
MiB. Canvas2D still allocates numeric rectangles during clipping. WebGPU's total
sampled allocations remain dominated by the draw path. App still copies 288 KiB
of repeated-placement geometry across the 36-frame, 512-sample scroll window.
Sampled allocations estimate churn, and whole-page heap size includes the
example, renderer, and harness.

The independent implementation review caught stale picking before RAF, cached
hit footprints that lost their presentation reference, repeated scope sampling
in input queries, and temporary export layout clamping. The implementation
addresses those cases. Focused regressions check nested scrollbar movement,
immediate picks, screen state while raster encoding is pending, and a
fractional-DPR SVG raster capture while the interactive view scrolls.

WebGPU submits and copies each selective raster run before restoring live
resources. The canvas bitmap copy synchronizes submitted writes, so one detached
target can serve consecutive runs. The two-run Chrome regression checks that the
first image survives the next draw.
[WebGPU canvas bitmap hooks](https://www.w3.org/TR/webgpu/#html-specification-hooks)

The committed runtime diff adds 841 and removes 556 non-comment production
JavaScript lines across Core and App, a net increase of 285 lines against
`cb3370ad9`. Core accounts for 264 lines and App accounts for 21. This includes
explicit presentation sampling, shared picking invalidation, and export capture
and restoration.

Verification passed 6,002 Vitest tests, 41 Chromium checks across Canvas2D,
WebGL, and WebGPU, workspace TypeScript, repository lint, and release checks.
The release preview resolves to a patch.

## SLOC trimming pass

Commit 0eb96a5b8 removes 103 net non-comment production JavaScript lines from
the implementation. The full diff against cb3370ad9 now adds 808 and removes 626
lines, a net increase of 182. The pass shares WebGL framebuffer readback and the
export restoration scope, consolidates source rectangle construction and aligned
grid geometry, and freezes SVG-owned results in place. The nested layout medians
before and after the trim were 0.95 and 0.98 ms with fixed inputs and 1.21 and
1.18 ms with changing inputs. The existing patch changeset still covers the
branch behavior.

## Export layout ownership exploration

A completed [LayoutResult](../../packages/core/src/view/layout/layoutResult.js)
owns ordered commands and their placements. Its views, mark encoders, and
presentation sources still belong to the live hierarchy. An export that calls
[View.arrange()](../../packages/core/src/view/view.js) writes the view's
occurrence bounds, automatic width and height parameters, and triangle aspect
parameter. Grid and facet arrangement also write hit geometry and scrollbar
ranges. App's [SampleView](../../packages/app/src/sampleView/sampleView.js)
updates its row scale and camera-dependent placement source.
[GenomeSpy](../../packages/core/src/genomeSpyBase.js) currently preserves
scrolling, restores the screen with a complete layout and redraw, and leaves
readback or encoding to the backend.

Two headless probes on the trimmed implementation establish the boundary.

- A width-driven text mark displayed 100 at the screen width. Arranging the same
  view for an export width of 180 produced the correct export label, and
  replaying the old screen result then displayed 180. A separately prepared
  runtime produced an export label of 180 while the live result still
  displayed 100. Copying rectangle values alone cannot isolate the inputs to
  encoders.
- The
  [scrollable sine facets](../../examples/core/facet/sine_offsets_scrollable.json)
  were arranged at 381 × 233 logical pixels and scrolled 96 pixels. Replaying
  the result preserved the live bounds reference and the scroll offset. All 64
  point placements and their clips matched a fresh arrangement at DPR 1.
  Arranging at DPR 1.25 changed the geometry. The probe compared numeric bounds
  and clips. It did not establish pixel or SVG equivalence across renderers.

### Reuse the settled result when inputs match

The smallest candidate uses the existing
[layout publication](../../packages/core/src/rendering/canvasLayout.js) as the
source of geometry for synchronous export drawing. Carry the settled logical
extent and arrangement DPR with the published result. Flush pending updates
before using screen defaults. Reuse the result only when the requested logical
extent and arrangement DPR match it and the export uses the same layout inputs.
Keep export backgrounds, targets, and encoders local to the consumer. Borrow the
result for a synchronous sample. A path that can await rasterization needs
independent geometry or a rasterizer that stages all draws before yielding.

Vega provides a precedent for replaying an existing layout into a separate
renderer at an output scale. GenomeSpy also exposes an independent logical
extent, and its layout uses DPR for pixel alignment. Plotly handles changed
logical dimensions by constructing a separate plot with copied inputs. Applying
that approach here would also need to preserve current data publications,
mutated views, scale domains, parameters and selection, and App's sample
grouping and camera.
[Vega headless rendering](https://raw.githubusercontent.com/vega/vega/main/packages/vega-view/src/render-headless.js)
·
[Plotly image export](https://raw.githubusercontent.com/plotly/plotly.js/master/src/plot_api/to_image.js)

Verify the candidate with the scrollable sine facets, a width-dependent guide or
text mark, and the GenomeSpy paper spec grouped with peek active. Compare SVG
structure and PNG output, prove a matching export needs zero arrangements, and
exercise pending resize, DPR mismatch, and a held hybrid raster draw. Measure
default export latency and production SLOC before keeping a separate
matching-input path. A tentative commit is
`refactor(core): reuse settled layout for matching exports`.

### Matching export replay results

The prototype uses the existing completed layout publication for PNG export,
vector SVG and instance analysis. It compares logical width, logical height, and
the arrangement DPR at draw time after flushing pending layout work. SVG
considers the actual commands before borrowing the result and keeps hybrid
rasterization on its export-owned layout. Resizing or changing the requested DPR
still arranges export geometry and restores the interactive result before
readback or encoding continues.

In Chrome, each workload alternated the temporary layout and replay paths nine
times on the same loaded visualization after warmup. That controls for variation
in the paper spec between separate launches. PNG and SVG bytes, instance counts,
screen bounds, and scroll offsets matched within the same session. Matching
exports went from two arrangements to zero.

| Workload                             | Fresh arrangement (ms) | Replay (ms) |
| ------------------------------------ | ---------------------: | ----------: |
| Paper, grouped by patient, PNG       |                   33.4 |        20.4 |
| Paper, grouped by patient, SVG       |                   41.2 |        38.5 |
| Scrollable sine facets, PNG          |                   22.2 |        19.4 |
| Scrollable sine facets, SVG          |                    8.6 |         6.7 |
| Scrollable sine facets, SVG analysis |                    5.0 |         2.9 |

PNG measurements were more variable than vector export. An earlier paired run
measured 24.6 to 19.0 ms for the paper PNG. Width-dependent text matched on
Canvas2D and WebGPU with or without replay. Changed logical dimensions, changed
DPR, and hybrid SVG also preserved output while using the temporary layout path.
The new Canvas regression checks clipped scrolled geometry, zero arrangements
for matching export formats, and a fallback on DPR mismatch.

The replay path adds 52 net non-comment production JavaScript lines relative to
the SLOC trim and brings the full diff to 234 net lines against cb3370ad9. The
added code carries the already-published layout and its dimensions into a
synchronous export scope shared by the consumers. The stable improvement is two
fewer arrangement passes, including live layout and picking plan restoration.

### Keep the resized export scope for now

Full isolation at a different logical extent needs an owner for export-local
layout-dependent expressions and any state they drive, such as guide data,
scales, or encoded marks. Moving hit geometry into the result would help, but
would leave that runtime dependency in place. A second full runtime would
duplicate graph preparation and complicate transferring live state. The probes
do not establish a smaller general replacement for the existing scope.

There is a narrower opportunity in hybrid SVG. The built-in rasterizers stage
pixels synchronously once their targets and modules are ready. Earlier backend
preparation might avoid some geometry copying and Canvas2D fallback relayout.
The exported SVG helpers also accept an asynchronous raster callback, so that
compatibility path still needs a stable export sample. Evaluate the ownership
and SLOC of any such change across both entry points before replacing the
current implementation.

### Use pixel ratio only for output resolution

The public export options already describe pixel ratio as physical pixels per
logical pixel. Match the published screen layout by logical width and height,
and arrange temporary exports at the default logical DPR of 1. Renderers keep
using the requested output ratio for their targets, clipping and readback.
Accept the resulting differences in edge snapping relative to a fresh
arrangement at the output DPR.

A hybrid SVG will use the same export-owned layout for vector commands and all
raster runs. Freeze that layout only once before starting rasterization,
retaining the current scroll restoration and compatibility with asynchronous
raster callbacks. Matching PNG and vector SVG can still borrow the settled
screen layout synchronously. Asynchronous Canvas2D fallback still restores the
requested dimensions for encoders before replaying the captured geometry.

Check 1× and 2× PNG exports of scrolled Core and App layouts, temporary
arrangement for a different logical size, and a fractional-scale hybrid export
with a held raster callback. Compare layout passes, PNG dimensions, SVG
placement and production SLOC against the replay prototype. The working commit
title is `refactor(core): decouple export layout from output resolution`.

Chrome exported 2400 × 1320 PNGs from the grouped paper and scrolled sine views
at 2×, with zero arrangements and unchanged interactive scroll offsets. The sine
fixture used a fractional display DPR. A width-dependent text fixture also
needed zero arrangements for 2× PNG in Canvas2D and WebGPU. Changing the logical
width still ran two passes, including live restoration. For hybrid SVG at 1.25×,
the same fixture went from three passes to two across those backends and
produced byte-identical SVG in the before and after runs. The held-raster
regression checks that rasterization still sees the original captured scroll
geometry after resolution-independent arrangement.

This removes 38 production JavaScript lines from the replay prototype. The full
branch is now 196 net lines above cb3370ad9, with 14 of those lines added after
the committed SLOC trim.

### Final export and geometry trim

The next pass routes asynchronous Canvas2D fallback through the same export
scope as direct drawing, with a regression for restoring encoder dimensions
while replaying the captured SVG geometry. PNG export uses one canvas encoding
helper across WebGL, Canvas2D, and WebGPU. WebGL's draw, readback, and
framebuffer cleanup share a scope. App summary clips and offsets reuse the
existing geometry paths.

The pass adds 182 and deletes 222 non-comment production JavaScript lines
relative to 0a3a95be4. The full diff against cb3370ad9 now adds 1001 and deletes
845 lines, a net increase of 156.

Twenty paired export cases produced matching PNG and SVG byte digests, output
dimensions, arrangement counts, screen bounds, and scroll offsets. The cases
included the grouped paper spec, scrolled sine facets, and a width-dependent
text fixture on Canvas2D and WebGPU. Matching-size 2× PNG exports still use zero
arrangements, and fractional-scale hybrid exports still use one arrangement plus
the screen restore.

Final local checks passed 6,004 Vitest tests, 41 Chromium checks, workspace
TypeScript, lint, and release policy. The release preview resolves to a patch.

## Scope at merge

The implementation delivers numeric arranged bounds, explicit presentation
sampling for scrollbars and App peek, synchronous picking against the sampled
geometry, and the export behavior and verification recorded above. The
committed architecture documents describe the resulting layout and rendering
boundaries.

The standalone placement-scope graph proposed in the initial milestones is
discarded for this PR. The implementation uses the numeric rectangle
operations and existing repeated-placement source. The proposal to arrange
hybrid SVG at separate DPRs is superseded by one logical arrangement shared by
vector and raster output. A detached runtime for resized exports and a
comprehensive allocation threshold across renderer hot paths are outside the
completed scope. Animated reordering and subtree-bounded arrangement remain
separate work.
