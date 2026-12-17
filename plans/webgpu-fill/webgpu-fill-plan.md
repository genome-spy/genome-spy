# WebGPU buffer preparation

Reduce warm replacement time from published collector blocks to queued uploads
for the BAM alignment example. Keep the same grammar, public APIs, visibility,
picking IDs and text layout. Drawing, inter-track sharing and persistent staging
buffers are out of scope. The only dataflow change in either pass is certifying
complete aggregate columns in the second pass. Scratch reuse did little for time
through queue completion in the Chrome pilot.

## Ownership and milestones

Follow the
[rendering boundary](../../packages/core/docs/architecture/rendering.md). Core
owns accessor and scale semantics, physical selections and x queries. The
renderer owns glyph packing and GPU resources. Keep each shortcut local with the
existing generic path available. No spec migration or user docs are needed for
these unpublished WebGPU changes.

1. `perf(core): reuse WebGPU series writers across publications` — Key generated
   loops by accessor in webGpuMarkData.js, passing fresh conversions and
   buffers. Measure the threshold for smaller series including first use. Check
   fresh selections, normalization and invalid values after replacement.
2. `perf(core): index single-bin WebGPU intervals as one span` — Scan dense u32
   interval columns in logical order and collapse a sorted span only when all
   endpoints occupy one bin. Reuse binnedIndex.js boundary math. Preserve point
   searches, multi-bin fallback, facet offsets, empty blocks, zero widths,
   unsorted rejection and half-open queries. Require single-segment field paths
   and test the maximum end as a point to cover zero-width edge items. Check
   WebGL's shared utility too.
3. `perf(core): copy compatible WebGPU index columns directly` — Opt regular
   index channels into contiguous u32 copies or selection gathers. Test multiple
   blocks and retain conversions for normalization, expressions, IDs, non-u32
   and high-precision inputs.
4. `perf(webgpu-renderer): pack repeated single glyphs directly` — Reuse outline
   shaping for unique printable ASCII labels. Write glyphs, metrics and logical
   offsets directly on eligible text updates. Keep validation, atlas order,
   empty outlines, effects and general layout intact. Compare scalar and array
   replacements, changing alphabet order, fallback transitions, validation
   before any writes, draw subranges and actual upload bytes.
5. `perf(core): memoize single-character WebGPU category IDs` — Cache
   conversions per extraction for repeated ASCII symbols in
   webGpuMarkAdapter.js. Preserve first-use order, dictionary codes, general
   keys and invalid values. Check scale and data changes.
6. `perf(core): reuse matching WebGPU opacity series` — Extend existing per-mark
   series reuse to compatible numeric fill and stroke opacity with identical
   field and normalization. Keep scale leaves independent and tag only float
   conversion so aliases stay valid across replacements. Test differing
   encodings.

## Verification and risks

Run focused Vitest suites per milestone. Compare the HG002 example and local 100
kb 200× short and long BAM fixtures in Chrome. Separate CPU preparation from
queue completion, excluding draw submission and dataflow. Compare uploads and
range queries with baseline, accounting for intentional alias compaction.
Exercise minMapq changes and check GPU errors. Prefer measured gains over more
specialized code. Watch cold compilation, bins crossed near boundaries, and
glyph fallback cost. Run package type checks, lint and release checks, review
integration independently, then measure and trim production lines.

## Outcome

All six milestones are complete. The plan review clarified bin edges and alias
stability. Integration review led to deferring writer compilation for small
non-u32 inputs and eliminating the identity offsets for one-glyph labels. A
trial of the general physical-row helper slowed the interval scan in paired
runs, so the scan keeps its local selection lookup.

Chrome 159 on Apple Metal, median warm replacement times in milliseconds. Each
comparison used the same BAM example and either the local HG002 file or the
first 100 kb of the indicated synthetic fixture at 200× coverage.

| Sample      | Mark instances | CPU before → after | Through queue completion |
| ----------- | -------------: | -----------------: | -----------------------: |
| HG002       |         37,625 |          4.5 → 1.5 |                4.7 → 1.7 |
| Short reads |        379,700 |        27.2 → 11.5 |              28.3 → 12.3 |
| Long reads  |        780,589 |        53.7 → 25.4 |              55.7 → 27.6 |

The measurements replayed published collector blocks into retained GPU
resources, excluding dataflow, startup and drawing. Logical series, glyph
uploads, 513 range queries per mark and row counts after minMapq changes agreed
with baseline. Opacity aliasing reduced uploaded bytes in every workload. Medium
fills defer writer creation until reuse. Cold application startup was outside
the timed interval.

Focused Core and renderer unit suites, native GPU tests, package type checks,
changed-file lint and release checks passed. This first pass is confined to
unpublished WebGPU behavior and needs no changeset.

## Second pass on series extraction

Keep the same measurement boundary and correctness checks. This pass includes
one shared dataflow metadata change. Aggregate owns its complete output arrays
and can certify them for all readers without changing the table or teaching
renderers about aggregation. No public API or migration is involved.

1. `perf(core): gather checked u32 values for WebGPU indices and picking` —
   Extend the existing identity conversion in webGpuMarkData.js to dense numeric
   values. Preserve selection order, the typed copy and fallbacks for fractions,
   invalid IDs, normalization and high precision.
2. `perf(core): scan WebGPU category widths by index` — Keep width promotion
   across updates and check boundary IDs in webGpuMarkAdapter.js.
3. `perf(core): certify dense aggregate outputs` — Mark complete columns at
   publication in aggregate.js. Verify grouped and compact results and
   downstream field reads, including missing values.
4. `perf(core): fill WebGPU text with the series writer` — Preserve string,
   scale, format and null semantics for constant and varying labels. Check
   selected rows and updates without widening numeric copy behavior to strings.
5. `perf(core): avoid repeated WebGPU quantitative conversion` — Reuse the known
   finite-number normalization only for compatible float series. Keep infinity
   diagnostics and conversions for all other accessors.

Measure each change against its predecessor and keep only demonstrated wins.
Compare combined CPU and queue times against the first pass on all three
samples. Review independently, address findings, then simplify and count
production lines. Leave renderer interleaving and x indexing alone given the
trial results.

### Second pass outcome

All five changes showed a CPU gain on at least one 200× sample and are complete.
The reviews led to testing negative fractions, using one copy mode and dropping
the unused visitor index. Keep separate typed and checked gathers. Combining
them cost 1.0 ms on short reads and 2.4 ms on long reads in paired trials.

Median milliseconds in separate Chrome 159 processes on Apple Metal, using the
same warm replay as above. The baseline was the first pass before the rebase
(now 21c660dee).

| Sample      | Replays per version | CPU before → after | Through queue completion |
| ----------- | ------------------: | -----------------: | -----------------------: |
| HG002       |                 180 |        1.55 → 1.20 |              1.75 → 1.30 |
| Short reads |                  90 |       12.00 → 9.40 |            12.90 → 10.25 |
| Long reads  |                  70 |      25.35 → 20.55 |            27.30 → 22.60 |

Logical series, uploaded buffer hashes and 513 range queries per mark matched.
Buffer hashes and row counts also matched after changing minMapq to 46, 54
and 0. Core WebGPU, columnar and accessor tests, type checks, changed-file lint,
formatting, dependency and release checks passed. The internal aggregate
metadata and unpublished WebGPU work require no release note.

## Final disposition

All eleven optimizations were retained after measurement, review and trimming.
The second pass reduced its net production growth from 30 to 18 lines. Further
changes to renderer interleaving and x indexing were discarded because the
trials did not improve fill time. No implementation tasks remain. After
rebasing, all 665 focused tests, both package type checks, changed-file lint and
release checks passed. The PR preserves the results after plan retirement.
