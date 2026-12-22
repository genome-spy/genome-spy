# Prepare WebGPU series away from the render thread

[PR 4 of #900](https://github.com/genome-spy/genome-spy/issues/900) gives
`@genome-spy/webgpu-renderer` one way to pack numeric series for both ordinary
calls and workers. A worker can produce the first upload before a mark exists. A
live mark retains the GPU buffer and small metadata. It releases its references
to the source series and packed upload as soon as the writes return.

## Implemented API

Keep `renderer.createMark(rectMark, config)` with typed arrays and
`mark.series.replace({ x, x2, uniqueId })` unchanged. The opt-in version uses
the same definition, config and handle. Here `xScale` and `yScale` are already
configured on the host.

```js
// Host
import { series } from "@genome-spy/webgpu-renderer/series";

const config = {
  channels: {
    x: { data: series(), scale: xScale },
    x2: { data: series(), scale: xScale },
    y: { value: 0, scale: yScale },
    y2: { value: 1, scale: yScale },
    uniqueId: { data: series() },
  },
};
const layout = renderer.seriesLayout(rectMark, config);
worker.postMessage(layout);

let mark;
function accept(prepared) {
  if (mark?.series.canReplace(prepared)) {
    mark.series.replace(prepared);
  } else {
    const next = renderer.createMark(rectMark, config, { series: prepared });
    if (mark) renderer.destroyMark(mark.markId);
    mark = next;
  }
}
```

```js
// Worker, once both the layout and the source columns are available
import { prepareSeries } from "@genome-spy/webgpu-renderer/series";

const prepared = prepareSeries(layout, { x: starts, x2: ends, uniqueId: ids });
postMessage(prepared, prepared.transferables);
```

`series()` marks data supplied later. Its identity has no meaning. In a deferred
config, mark every series and keep constants, predicates and scales local. The
opaque, cloneable layout survives changes to row count, domain and viewport. The
same handle accepts complete raw or prepared replacements. Call `replace`
directly for stable formats. If widths or sharing can change, `canReplace`
avoids inspecting the packet or keeping the last upload. The example assumes a
fixed config. Reapply any live slot changes when recreating a mark.

## What the prototypes established

Scratch probes used synthetic data and renderer code matching `5302d6c9d`.

- With the real rect definition, a TypeScript sketch inferred `x`, `x2` and
  `uniqueId` and rejected missing or extra keys, typos, data plus value, and
  missing packets. A saved `series: true` widened to `boolean`. Importing even
  `TypedArray` from the root required `HTMLCanvasElement` in a worker. Isolated
  types and a mutable `ArrayBuffer[]` transfer list compiled.
- A Node worker received requirements from the host normalizer, packed with the
  existing algorithm and transferred only fresh storage. The sources remained
  readable. The browser bundle of the scratch packer pulled in only `types.js`,
  `highPrecision.js` and `packedSeriesLayout.js`.
- On a mock device, modified rect, rule, arrow and analytic point programs
  matched unmodified programs for 2 → 128,132 → 1 → 0 rows and a final raw
  replacement of 3 rows. Upload bytes and offsets, allocations, bind group
  counts and picking invalidations matched, including aliased x/x2, Float64
  positions above 2³³, high-bit IDs, 8/16-bit fields and split point paint. The
  integration checks below cover pixels and picking. Core worker dispatch
  belongs to PR 6.
- Different field orders or paint splits produced different bytes at the same
  length. A format comparison detected both, plus a width change from 8 to 16
  bits (both uploads were 32 bytes) and an alias split across transfers.
- Forced Node GC left the first and last of three 1 MiB inputs reachable from a
  stock rect's `_markConfig` and `_channels`. Nested fill, scalar input and
  placement also retained both generations in a separate probe. With
  metadata-only creation, raw replacement and prepared replacement, a live
  65,536-row rect retained none of the input or upload buffers.

## Ownership and scope

Follow the
[Core boundary](../../packages/core/docs/architecture/rendering.md#webgpu-integration-boundary).
Core owns columns, row order, category IDs and revisions. The renderer owns
channel interpretation, packing, compatibility and GPU resources. The host
derives requirements because arrays alone cannot identify scale conversion,
vector arity, conditional targets or point paint. Reusing the config avoids a
second mark factory. Validate it again at creation.

[WebGPU copies the source of each write](https://www.w3.org/TR/webgpu/#dom-gpuqueue-writebuffer).
[Three.js offers an upload cleanup callback](https://threejs.org/docs/pages/BufferAttribute.html#onUpload).
Complete replacement lets this renderer release series automatically. Keep CPU
data with independent readers such as uniform staging, scale tables, placement
rectangles for clipping and text draw offsets. GC timing and caller-owned
references are outside the renderer's control.

PR 5 separates Core channel extraction from live state and revisits arrays
retained by `webGpuMarkAdapter.js` and `webGpuSurface.js`. PR 6 handles worker
dispatch and stale revisions through the optional WebGPU adapter. Document the
new subpath at that boundary when Core adopts it. No changes here to collectors,
Canvas, SVG export, WebGL or table transfer. No pileup speedup assumed yet.

Keep logical names stable and physical offsets, stride and buffer count private.
Defer column updates, storage changes, a public writer and dirty tracking.
Removing the opt-in API should leave ordinary packing and automatic release
intact, with no worker awareness in draw code.

## Implementation stages

Paths are relative to [the renderer](../../packages/webgpu-renderer/).

### 1. Share device-independent preparation

- [x] Extract the pure work from `src/marks/programs/internal/seriesBuffers.js`
      and `packedSeriesLayout.js`. Use one count check, alias policy, layout
      builder and packer for creation and replacement. Return packed words,
      count and compact facts. Keep current readers of the source arrays working
      until stage 2.
- [x] Infer narrow widths and aliases by typed array identity on first pack.
      Keep required aliases and widths for raw updates. Preserve cell
      predicates' disabled aliasing, explicit count prefixes, index conversion
      and exact bits. Keep device checks before local staging, including the
      minimum four-byte GPU binding for zero rows. The manager owns allocation,
      upload and destruction.
- [x] Cover mixed types, subviews, sharing, growth, shrink, zero, split paint
      and limit failures in existing tests. Check pure imports in a worker. No
      public API or migration yet.

Implemented in
`refactor(webgpu-renderer): separate series packing from GPU uploads`.

### 2. Release ordinary numeric inputs after upload

- [x] Separate transient inputs before retaining configs, analysis and slot
      closures in `baseProgram.js`, `channelConfigResolver.js` and
      `scaleResources.js`. Include nested `conditions[].channel`, scalar inputs
      and placement. Keep placement mode only. Remove the write-back in
      `SeriesBufferManager.applySeries` and fallback to previous data. Leave
      caller objects untouched.
- [x] Identify series without arrays in `src/types.js`, `channelAnalysis.js` and
      `rgba8Unorm.js`. Distinguish fragment inputs and values. Exercise a nested
      RGBA8 fill and ordinary creation with multiple series branches.
- [x] For `rectProgram.js` derive finiteness only for eligible clamped linear
      fill branches during preparation. Store that summary with each upload and
      read it after `super()` initializes the base program. Test nonfinite →
      finite replacement. Check text counts while inputs exist and preserve
      raster cells.
- [x] Detach inputs after calls, redraw and replace. Cover text count errors,
      raster tiles, visibility and placement. Inspect retaining paths separately
      with a live mark. Avoid GC timing assertions in CI. Document borrowed
      inputs in `docs/retained-updates.md`. No caller migration.

Implemented in `refactor(webgpu-renderer): release numeric series after upload`.

### 3. Expose prepared creation and replacement together

- [x] Add the typed `./series` export, `Renderer.seriesLayout` and opt-in
      signatures in `src/index.d.ts` and `src/renderer.js`. Have built-in
      numeric definitions share the program's channel specs, paint policy and
      config resolution, including point shapes and ribbon validation. Reject
      preparation for custom definitions, text and raster. Preserve their
      ordinary calls.
- [x] Reuse host normalization in spec order, shared-scale validation and
      `BaseProgram`'s logical targets. Include named inputs and
      `__placementIndex` for per-instance placement, as in raw replacement. Use
      the public name for a conditional series. Project cloneable requirements
      without GPU allocations.
- [x] Check each marker resolves once and every series is marked. Reject unknown
      names, `shape` overridden by a fixed path, `__placementIndex` collisions
      and multiple series branches of one logical channel. Exercise these with
      JS callers. Keep the extra checks local to deferred configs.
- [x] `prepareSeries(layout, arrays, count?)` validates complete inputs and uses
      stage 1. Return a plain tagged packet for matching package builds.
      Transfer only fresh packed storage. Require agreement with any explicit
      creation count. Reject a separate count on prepared replacement.
- [x] Before mutation, verify the packet against current config or retained
      layout. Check ordered names and targets, scalar types, components, index
      conversion, paint policy, required summaries, widths and aliases. Derive
      offsets locally. Check safe size arithmetic, live storage, exact length
      and device limits. Distinguish packets from raw maps without class
      identity.
- [x] `series.canReplace` compares formats, ignoring row count. Share this check
      with `replace`, which always validates the packet. Test widening and alias
      changes across transfer with the recreation order used by
      [WebGpuSurface](../../packages/core/src/rendering/webgpu/webGpuSurface.js).
- [x] Use `_applyPreparedSeries` for both uploads. Preserve capacity-relative
      paint offsets, binding reuse, order invalidation, count and picking. Do no
      per-row host work. Test equal-length mismatches, detached buffers, bad
      counts, invalid aliases and limit errors. Validation failures must leave
      the previous mark drawable and pickable without any writes.
- [x] Extend `test-types/publicApi.ts` for the example and invalid calls. Keep
      shared types in the pure subpath. Compile a worker consumer with ESNext
      and WebWorker alone and `skipLibCheck: false`. Exercise actual transfer.
      Check the production entry imports no DOM, device, shaders, programs or
      Core. Document the workflow in the retained updates guide and a
      renderer-only story.

Implemented in `feat(webgpu-renderer): accept transferable prepared series`.

## Integration and review gates

- [x] Review ownership and the public API with independent reviewers. Live
      ordinary and prepared marks released their source and upload buffers in
      forced-GC probes. Fix the raster closure, optional channel handling,
      conditional types, packet key checks and validation of raw replacements.
- [x] Compare ordinary and transferred intervals in Chrome WebGPU with shared
      scales, selection and placement. Pixels and picked IDs matched after
      detachment and a rejected replacement. Shrinking, emptying and refilling
      points returned the expected hits. Panning only wrote uniforms.
- [x] Check renderer types, Vitest, lint, packaging, bundle isolation and
      Storybook. Exercise a real worker using the built bar example. Compile a
      worker-only TypeScript consumer without DOM libraries.
- [x] Check Core types and the WebGPU adapter and surface suites. Smoke-test the
      [ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) from
      100 kb to chr6:36,580,307–36,580,356 with a local WebGPU build. Check
      backbone, deletion and base labels and confirm stable hover IDs through a
      two-base pan. Core still uses ordinary calls.
- [x] Run the complete renderer Playwright GPU suite. All 165 tests passed after
      updating the two atlas comparison fixtures to use the assembled path
      shader. The unmodified base reproduced the missing helper.
- [x] Reject ambiguous series markers before inferring column names. A
      regression test covers an interval endpoint that can be a series or a
      constant. A strict consumer also rejected `Series | undefined` and
      accepted optional constants.
- [x] Reconcile the completed work for retirement. Remove this plan in the next
      commit. Steps 5 and 6 of #900 cover Core extraction and worker dispatch.
