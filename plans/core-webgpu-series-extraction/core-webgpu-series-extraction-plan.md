# Extract WebGPU series from Core collector blocks

Step 5 of [#900](https://github.com/genome-spy/genome-spy/issues/900) builds on
[the renderer's prepared series API](https://github.com/genome-spy/genome-spy/pull/911).
Core currently fills typed arrays during mark translation, caches them by mark
and keeps them on the surface to detect changes. This ties extraction to live
views and keeps copies of the encoded fields after GPU upload.

For eligible marks, produce a small description of the columns to read, execute
it **locally**, then create or update a mark from a complete prepared packet.
The same description must work after structured cloning. A pan within the loaded
window should only change live resources and draw ranges.

## What the prototypes established

Scratch experiments against `ed00235d7` used the
[ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) mark
definitions and inherited encodings with synthetic post-transform rows. Core's
headless engine built the real encoders, genomic coordinates, identifiers and
collector blocks. The probes used a copy of Core's field writer, the real
renderer with a mock device, and a Node worker. The worker received cloned test
blocks and transferred only the fresh packet storage back.

| Layer           | Series keys | Distinct arrays | Upload bytes, 6 rows → 4 rows |
| --------------- | ----------: | --------------: | ----------------------------: |
| Mismatch rect   |           8 |               6 |                      144 → 96 |
| Deletion rule   |           5 |               4 |                       96 → 64 |
| Backbone arrow  |           8 |               6 |                      144 → 96 |
| Soft-clip arrow |           7 |               6 |                      120 → 80 |

- Initial uploads matched byte for byte across ordinary, local prepared and
  worker-prepared calls. Transferred replacements matched ordinary replacements
  with reordered selections across two blocks. All four marks shared the lane
  between `y` and `y2`. Mismatch and backbone each shared their opacity field.
  Separate checks matched for a 10,001-row mismatch including null qualities and
  a rect with positions above 2³³.
- Each frame plan prepared once across a 100 kb view, zoom to
  chr6:36,580,307–36,580,356, picking pass and two-base pan. There were no
  subsequent series writes. A changed data revision or simulated topology change
  caused one replacement. Two rects sharing an x scale reused both uploads
  across equal-sized layouts. Changing the shared range recreated both handles
  and needed fresh packets.
- A dictionary with levels G/C/T/Z and selected codes 0/2/1/0 produced IDs
  3/2/1/3 for a shared scale seeded A/C/T/G/N. Reversing the order of the
  exported value/ID pairs preserved the bytes. A stale copy would have assigned
  Z the next ID, 5. A sibling had already claimed 5 for Q. The host assigned Z
  ID 6. Rejecting the miss and using the host indexer worked. Widening a
  category from 8 to 16 bits required recreation. Later small IDs kept 16 bits.
- With encoders and scales already initialized, all four translations also
  worked without any blocks or row count. The probe evaluated constant accessors
  against an empty datum and let the packet supply the count. It did not test
  dispatch before scale initialization.
- After clearing mock call history and forcing Node GC, a live ordinary mismatch
  retained six of six extracted buffers. A live prepared mark retained zero of
  six. Neither retained the packed upload. This measures extracted buffers only.
  Old publications and peak memory need separate checks.
- An isolated minified browser build (esbuild 0.28.2) was 13,064 bytes. Adding a
  direction lookup imported from the arrow mark brought in shaders and grew it
  to 131,139 bytes. A separate probe calling `ColumnarMarkData.writeSeries`
  pulled in the expression compiler. The production worker already shares
  dependencies with these modules, so its size delta must be measured
  separately.
- The [renderer declarations](../../packages/webgpu-renderer/src/index.d.ts)
  reject a runtime `Record<string, Field | Constant>` because every possible key
  would have to be a series. A string-indexed case in `CheckedConfig` and
  `ChannelSeriesKeys` compiled the three built-in definitions through layout,
  preparation, creation and replacement in strict TS and checked JS. The
  existing public type tests passed. Additional strict probes still rejected
  optional markers on literals, typos, raw arrays and wrong packets.

These probes establish feasibility. The scratch collector hooks, mock device and
worker harness stay out of production. Browser pixels, picked IDs, real BAM
loading, facet changes and end-to-end timings still need verification.

## Design and boundaries

Paths below are relative to
[Core's WebGPU adapter](../../packages/core/src/rendering/webgpu/). Follow the
[rendering boundary](../../packages/core/docs/architecture/rendering.md#webgpu-integration-boundary)
and the
[renderer guide](../../packages/webgpu-renderer/docs/retained-updates.md#preparing-numeric-series-in-a-worker).
Keep all renderer imports in the optional adapter. Core describes **where values
come from**. The renderer's opaque `seriesLayout` describes **how to pack
them**. Keep physical layout, buffer validation and format compatibility in the
renderer.

- **Start narrow.** Prepare an entire field-backed rect, rule or arrow when it
  has at least one series and all inputs can be described. Allow live scalar
  properties, constants, shared scales and draw-based placement. A formula
  upstream of a field is fine. Keep the ordinary path for datum-reading
  expression encoders, conditional branches, nonvisual inputs, per-instance
  placement arrays, raw CSS color parsing, unsupported conversions, other marks
  and constant-only configs. Decide before filling columns. Never mix raw arrays
  and markers or catch genuine data errors as eligibility misses. Check
  `mark.nonvisualInputs` up front since the adapter adds those after paint.
- **One translation.** In
  [webGpuMarkAdapter.js](../../packages/core/src/rendering/webgpu/webGpuMarkAdapter.js)
  use the existing channel builders and resolved accessors. Choose the output
  mode once per mark. At the existing typed conversion sites, record a plain
  request and return `series()` in deferred mode. Keep ordinary callers using
  the same field readers and conversions. Avoid a second encoder walk that
  reimplements channel semantics. Keep the builder separate from
  `ColumnarMarkData`. Replace `data.readFirst` in eligible constant getters with
  the existing constant-accessor semantics. The prepared translation needs
  neither a block reference nor a dummy first row. Keep empty-frame skipping in
  the frame plan.
- **Small inputs.** A request carries the renderer channel name, normalized
  field name, finite-number policy and conversion. Use the accessor's
  `fieldBinding` after genomic linearization. For example, mismatch `x` reads
  `_linearized_chrom_mismatchStart` as an index, `fill` reads `base` through a
  categorical mapping, and `y2` aliases `y`. Preserve the existing sharing rules
  for matching index formats and opacity fields. Use the same typed array object
  for aliases. Keep diagnostics, accessors, views, scale functions and selection
  state out of the payload. Pass the ordered blocks separately. Never
  materialize rows for eligible fields.
- **Complete execution inputs.** Supply the renderer layout, ordered requests,
  ordered blocks with selections, lookup tables and prior category widths. Fill
  temporary arrays, then call `prepareSeries(layout, arrays)`. Return the opaque
  packet plus the next widths. Keep one width floor per mark/channel across both
  paths using `CATEGORY_SERIES_WIDTHS`. Do not infer widths by inspecting packet
  internals.
- **Stable IDs.** Use the scale's existing indexer as an explicit local input. A
  worker can supply a read-only lookup over host-assigned value/ID pairs keyed
  by logical channel. Use the
  [scale's stable IDs](../../packages/core/src/scales/scaleInstanceManager.js)
  even when the displayed domain changes order or omits levels. The worker must
  never allocate IDs. Avoid copying historical domains per frame. Dictionary
  codes are local to the dictionary, as in
  [Arrow's encoding](https://arrow.apache.org/docs/format/Columnar.html#dictionary-encoded-layout).
  Visit only selected codes, respect validity and keep the existing width floor
  per mark/channel. Fixed arrow direction codes come from the renderer's public
  constants on the host. Pass a small mapping so the executor never imports the
  arrow program.
- **Reuse.** Follow the idea of
  [explicit attribute dependencies in deck.gl](https://deck.gl/docs/developer-guide/performance)
  at whole-mark granularity. Compare the readout identity, accepted data
  revision, placement topology, ordered requests including sharing and formats,
  and categorical indexer identities. Reuse existing revisions and identities.
  Compare only small metadata on config misses. No per-frame hashing, array
  comparisons or traversal of scale domains for reuse. Separate source and
  topology identities from the x-index extent in `getPackedMarkData`. A
  range-index rebuild alone must not trigger an upload. Changing display order,
  mapping range, selection predicates, constant values or visible x interval
  alone leaves field data intact. A new handle always needs its own upload.
- **Deletability.** Only the adapter chooses prepared inputs. Removing that
  choice leaves shared column conversion, ordinary renderer calls and the
  existing frame and collector lifetimes intact. The only renderer change
  proposed is declaration support for dynamic maps. No grammar, runtime API,
  dataflow protocol, Canvas, WebGL, SVG readback or export behavior changes.

## Implementation stages

Each stage leaves a working renderer. Keep production and test size visible with
focused diffs. Fold duplicated work back into existing helpers.

### 1. Isolate field extraction

- [x] Extract the field-writing portion of
      [ColumnarMarkData.writeSeries](../../packages/core/src/rendering/webgpu/webGpuMarkData.js)
      into a worker-safe module under the adapter. Keep live expression binding,
      record fallback, facet order and x indexes with their current owners.
      Reuse `bindAccessorField`, `bindDictionaryIds`, selection order, dense
      writers and direct u32 copies. Preserve the stable binding or accessor
      identity used by `denseWriters` across loads. If needed, narrow the
      parameter of
      [bindDictionaryIds](../../packages/core/src/rendering/dictionaryIds.js) to
      the field binding it reads, keeping other callers working.
- [x] Share finite/NaN handling, ordinary and high-precision index conversion,
      u32 picking validation, enum checks and categorical narrowing with the
      ordinary path. Preserve the original `fieldBinding.diagnostic` locally.
      Use the existing mark and view context for local conversion errors.
      Reattaching diagnostics to failures returned over the worker transport
      belongs to PR 6. Do not duplicate the writer or retain arrays in the new
      module.
- [x] Extend existing mark data and adapter tests for selections, dictionary
      validity, aliasing, width growth and malformed values. Exercise a
      neighboring ordinary mark and expression fallback. No caller migration.

Tentative commit `refactor(core): isolate WebGPU field series extraction`.

### 2. Derive and exercise cloneable requests

- [x] Type-check the integration first. For a string-indexed channel map
      (`string extends keyof C["channels"]`), validate every entry against
      `DeferredChannel` and infer `string` for the series keys. The renderer
      checks actual names and completeness at runtime. Keep exact key and marker
      checks for literal configs. Cover both in
      [publicApi.ts](../../packages/webgpu-renderer/test-types/publicApi.ts).
      Carry a discriminated ordinary/prepared translation and retained state
      through Core. Preserve `SeriesMarkDefinition` and `PreparedMark` for the
      eligible branch. Keep markers out of ordinary `ChannelConfigInput`. Verify
      `seriesLayout`, `createMark`, `canReplace` and both replacement forms with
      checked JSDoc, without widening the adapter to `any`.
- [x] Implement the eligibility check and request collection at translation.
      Keep the production surface on ordinary calls until stage 3. Run real
      eligible configs through the new path in tests. Require every renderer key
      exactly once. Preserve logical IDs, scale bindings, normalization, count,
      `inputComponents`, bands, enum mappings and sharing. Exercise a field
      position with a late raw CSS color and another mark with a named input.
      Both must take the ordinary path from the start. Verify translation from
      initialized encoders without reading rows.
- [x] Run the same executor with local indexers and cloned value/ID maps.
      Exercise overlapping shared categories, explicit reordered domains,
      unknowns and a sibling claiming an ID. A missing lookup must be
      distinguishable from a data error. Local rendering uses the owning
      indexer. PR 6 can decline the affected worker result and prepare that mark
      locally from the same publication.
- [x] Clone all execution inputs, including the value/ID maps and width floors.
      Call `prepareSeries` and transfer the packet without a view or device.
      Keep expressions, shaders, built-in programs and the surface out of the
      executor bundle. Update the adapter import guidance in
      [Core instructions](../../packages/core/AGENTS.md) and the rendering
      boundary for the documented `/series` and `/high-precision` subpaths.
      Leave the default Core entry and dataflow worker imports unchanged.

Verified with the actual renderer on a mock GPU and a Node worker in the scratch
harness. All four pileup layers matched both initial and replacement uploads.
Shared category conflicts, width growth and high precision passed. The surface
adopts the typed translation and retained handles in stage 3.

Tentative commit
`refactor(core): describe WebGPU field inputs independently of live state`.

### 3. Upload locally and release temporary arrays

- [x] Carry the description alongside the translated config through
      [webGpuViewRenderingContext.js](../../packages/core/src/rendering/webgpu/webGpuViewRenderingContext.js).
      Preserve `getPackedMarkData` and per-occurrence ranges. Keep
      synchronization lazy at the first drawable occurrence and shared by
      painting and picking.
- [x] In
      [WebGpuSurface.updateMark](../../packages/core/src/rendering/webgpu/webGpuSurface.js),
      resolve and bind shared scales before deriving the layout. Prepare once on
      a data miss or handle creation. Use `createMark(..., { series })`,
      `series.canReplace` and `series.replace`. Preserve existing program,
      positional binding, placement and shared-handle recreation rules. Recreate
      on a mode switch or incompatible format. Create the successor before
      destroying its predecessor. Commit widths and reuse state only after
      success. Exercise widening, filtering back to low IDs and switching
      between ordinary and prepared calls without narrowing storage.
- [x] Bypass `SERIES_CACHE`, `collectSeries` and raw identity checks for this
      path. Release any stale ordinary cache when transitioning. Retain the
      config with markers and small reuse metadata. Leave columns and ranges
      with Core. Inspect live closures and bindings after an offscreen or empty
      publication, refill, detached export and disposal. A retained mark must
      not keep obsolete blocks alive through its value getters. Update the
      [adapter README](../../packages/core/src/rendering/webgpu/README.md) with
      ownership and invalidation rules. No user migration.

Tentative commit
`perf(core): upload prepared field series through the WebGPU surface`.

## Integration and review gates

- [x] Review the complete diff, fallback boundaries and retained references. Run
      focused adapter, mark data, surface and frame tests, renderer and Core
      type checks, lint, Core's `verify:bundle:minimal` and the renderer's
      `test:bundle`. Inspect the isolated executor's production imports. Check
      empty/refill, same-size data replacement, changing placement order,
      repeated facets, conditional and text fallback, and width/alias changes.
- [x] Compare browser WebGPU pixels and picked IDs against the ordinary path.
      Exercise the original 100 kb → chr6:36,580,307–36,580,356 zoom, a two-base
      pan, soft clips, filtering and hover. Include a shared-scale faceted
      example and a detached export followed by a live draw. Check one pack per
      changed logical mark and zero series writes on navigation alone.
- [x] Keep `seriesExtraction.<channel>` around each distinct local fill when
      bypassing `getCachedSeries`. The
      [legend](../../packages/core/scripts/testInteractiveLegends.mjs) and
      [selection](../../packages/core/scripts/testCategoricalSelectionIntegration.mjs)
      probes rely on these measurements. Assert activity on first upload before
      checking for zero additional fills and writes on pan and pick.
- [x] Profile equivalent publications for extraction, packing, upload time and
      retained buffers. Keep forced GC out of CI. Investigate any extra scans or
      material regressions before enabling the path. No frame-rate claim.
- [x] Reconcile the plan here and remove it in the following commit.

### Implementation results

- The production frame selects prepared fields for eligible rect, rule and arrow
  marks. Ordered blocks stay with the frame. The surface retains a publication
  symbol and the extraction metadata. A change to the x-index extent alone
  preserves that symbol. The adapter still owns scale IDs and width floors. The
  renderer gained declaration support for dynamic channels with no runtime
  changes.
- The first integrated version added 284 net production JS lines. Sharing enum
  readers and setting the ordinary count once reduced this to 230. After review,
  sharing category and integer conversions and dropping the duplicate retained
  count brought it to 178. The shared scale lifetime fix brought the final
  change to 205 against `ed00235d7`, excluding comments, tests and declarations.
- Review identified indirect reads such as `(datum || {}).opacity` with no
  statically named fields. Eligibility now uses the same cached column
  expression as ordinary rendering. Empty publications also replace occurrence
  ranges so a sorted x index releases the old selection and block. The opacity
  regression and a forced-GC probe with shared x and x2 both passed.
- Independent review exposed a shared scale lifetime bug. A failed resize could
  displace a sibling's scale and retain an unused GPU buffer. Candidate handles
  now stay local until mark creation succeeds. The regression test verifies that
  the surviving scale receives the next zoom and the rejected handle is released
  once, even with both x and x2 bound. A mock-device probe with an invalid arrow
  direction confirmed cleanup and the correct buffer write.
- Focused Vitest coverage, Core and renderer type checks, lint, minimal Core and
  renderer bundle checks, interactive legends and categorical selection passed.
  The selection probe timed out clicking during initial layout on the base
  revision too. It now waits for fonts and animations to settle. The
  shared-scale, five-track BigWig facet passed in Chrome.
- On the worker-enabled BAM example in Chrome, the prepared and ordinary paths
  produced identical settled canvas screenshots at overview, detail, pan, soft
  clips, filtering and after detached export. Hover IDs matched before and after
  filtering. The two-base pan uploaded only axis ticks and labels. An initial
  interval with exactly 100,000 between its endpoints timed out waiting for lazy
  readiness. Using hg38 chr6 positions 36,530,331 and 36,630,330 loaded the
  overview. The detail interval used zero-based positions 36,580,306 and
  36,580,356. No source or readiness changes here.
- In one Chrome comparison, aggregate series extraction during the zoom measured
  21.4 ms prepared and 23.1 ms ordinary. Series buffer writes took 4.6 and 5.6
  ms respectively. These include multiple publications and axes. In a separate
  mock-device probe over 20 warm replacements of 25,000 mismatch rows, median
  translation and synchronization took 0.39 ms prepared and 0.45 ms ordinary.
  Isolated packing took 0.13 ms. These are local checks for regressions, with no
  speed or frame-rate guarantee.
- In a scratch Node probe with forced GC and cleared mock history, a live
  mismatch mark retained zero of six extracted buffers on the prepared path and
  six of six on the ordinary path. Both packed uploads were collectible.
  Replaced blocks were collectible after emptying a live frame. Refill and
  picking succeeded. A Node worker transferred packets with the same upload
  bytes as the ordinary path across four pileup layers and changed selections.

### Follow-up decisions for #900

PR 5 ends with local preparation. Before committing to worker scheduling,
measure the cost of processing the overview during zoom and transferring unused
columns. A worker experiment should account for initial scale binding, repeated
dense fills, category IDs, handle recreation on unchanged data and peak memory
while shipping both tables and packets. Cloning creates new field bindings, so
the per-binding writer cache cannot reuse compiled writers across messages. Keep
tables available for synchronous view readback. Removing them requires a
separate decision about that public contract.
