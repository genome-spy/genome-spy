# WebGPU buffer preparation

Reduce warm replacement time from published collector blocks to queued uploads
for the BAM alignment example. Keep the same grammar, public APIs, visibility,
picking IDs and text layout. Drawing, dataflow changes, inter-track sharing and
persistent staging buffers are out of scope. Scratch reuse did little for time
through queue completion in the Chrome pilot.

## Ownership and milestones

Follow the [rendering boundary](../../packages/core/docs/architecture/rendering.md).
Core owns accessor and scale semantics, physical selections and x queries.
The renderer owns glyph packing and GPU resources. Keep each shortcut local
with the existing generic path available. No spec migration or user docs are
needed for these unpublished WebGPU changes.

1. `perf(core): reuse WebGPU series writers across publications` — Key
   generated loops by accessor in webGpuMarkData.js, passing fresh conversions
   and buffers. Measure the threshold for smaller series including first use.
   Check fresh selections, normalization and invalid values after replacement.
2. `perf(core): index single-bin WebGPU intervals as one span` — Scan dense
   u32 interval columns in logical order and collapse a sorted span only when
   all endpoints occupy one bin. Reuse binnedIndex.js boundary math. Preserve
   point searches, multi-bin fallback, facet offsets, empty blocks, zero widths,
   unsorted rejection and half-open queries. Require single-segment field paths
   and test the maximum end as a point to cover zero-width edge items. Check WebGL's shared utility too.
3. `perf(core): copy compatible WebGPU index columns directly` — Opt regular
   index channels into contiguous u32 copies or selection gathers. Test multiple
   blocks and retain conversions for normalization, expressions, IDs, non-u32
   and high-precision inputs.
4. `perf(webgpu-renderer): pack repeated single glyphs directly` — Reuse
   outline shaping for unique printable ASCII labels. Write glyphs, metrics
   and logical offsets directly on eligible text updates. Keep validation,
   atlas order, empty outlines, effects and general layout intact. Compare
   scalar and array replacements, changing alphabet order, fallback transitions,
   validation before any writes, draw subranges and actual upload bytes.
5. `perf(core): memoize single-character WebGPU category IDs` — Cache
   conversions per extraction for repeated ASCII symbols in webGpuMarkAdapter.js.
   Preserve first-use order, dictionary codes, general keys and invalid values.
   Check scale and data changes.
6. `perf(core): reuse matching WebGPU opacity series` — Extend existing
   per-mark series reuse to compatible numeric fill and stroke opacity with
   identical field and normalization. Keep scale leaves independent and
   tag only float conversion so aliases stay valid across replacements. Test differing encodings.

## Verification and risks

Run focused Vitest suites per milestone. Compare the HG002 example and local
100 kb 200× short and long BAM fixtures in Chrome. Separate CPU preparation
from queue completion, excluding draw submission and dataflow. Compare uploads
and range queries with baseline, accounting for intentional alias compaction.
Exercise minMapq changes and check GPU errors. Prefer measured gains over
more specialized code. Watch cold compilation, bins crossed near boundaries,
and glyph fallback cost. Run package type checks, lint and release checks,
review integration independently, then measure and trim production lines.
