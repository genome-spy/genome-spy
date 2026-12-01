# End-to-end categorical dictionary encoding

## Final disposition

This plan is complete for PR #786. The sections below preserve the original plan
and the benchmark record.

- Shipped native dictionaries for URL-loaded Arrow, bounded source encoding for
  built-in delimited and JSON readers, inline and named data, BigBed and Tabix,
  and demand tracing through compatible operators. Additional lazy sources and
  derived producers were deferred until they have representative fixtures.
- Shipped dictionary-aware gathering, direct RegexFold output, grouped count and
  Collect, categorical domain and GPU ID paths, and shared-column MergeFacets.
  Filter comparisons and `upper`/`lower` reuse encoded labels. Adaptive encoding
  of arbitrary materialized Formula results was removed after review. The extra
  pass can be reconsidered with a compelling workload.
- The ChromHMM coverage and lookup slot kernels were discarded after the replay.
  The retained benchmark checks the production summary. Additional
  selection-cache, viewport-indexing, and filter/count fusion work was deferred.
  The measured TSV and FUSE gains support the bounded rollout.
- Follow-up issues cover
  [projection pushdown](https://github.com/genome-spy/genome-spy/issues/787),
  [Parquet dictionaries](https://github.com/genome-spy/genome-spy/issues/788),
  [WebGPU point redraw](https://github.com/genome-spy/genome-spy/issues/789),
  [scale-domain cleanup](https://github.com/genome-spy/genome-spy/issues/790),
  [Epilogos optimization](https://github.com/genome-spy/genome-spy/issues/791),
  and
  [in-memory Arrow loading](https://github.com/genome-spy/genome-spy/issues/792).

## Original plan

Preserve compact category codes from source publication through transforms,
domain extraction, and rendering wherever the representation pays off. A
categorical consumer can nominate a field. Core decides whether its physical
column should use codes based on the data and the consumers that can reuse them.
Specs, row readback, selection values, and scale domains continue to use the
same logical values.

The first implementation covers flat string fields and uses the current Arrow
path as its reference. It adds shared encoding for eligible eager and lazy
publications. Efficient Parquet decoding and native Parquet dictionary handling
are follow-up work. Track the separate Hyparquet upgrade in
[#774](https://github.com/genome-spy/genome-spy/issues/774). The existing
decoded Parquet path remains a compatibility control. General MergeFacets
sharing, Epilogos algorithm changes, viewport scan indexing, and filter/count
fusion belong to separate performance work.

## Starting point

| Area             | Current branch                                                                                                                                                                                                                              | Work remaining                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Physical columns | Immutable string dictionaries, integer code lanes, optional validity, logical field readers, and dictionary-aware gather. Arrow IPC uses them for supported string fields and publishes one block per record batch under the original file. | Build bounded dictionaries from ordinary columns and connect that policy to existing source publications. Check mixed storage anywhere a transform publishes or gathers blocks.   |
| Consumer hints   | The TSV benchmark nominates fields from inferred nominal/ordinal scales and eligible single-key grouped counts. It encodes just before publication via browser module overrides.                                                            | Derive hints from bound fields and graph dependencies, apply them once per source revision, and remove benchmark-only feature injection when the production path is available.    |
| Transforms       | Filter and direct Project share storage. Field-aware operators can read labels. Single-field count uses slots across dictionaries. Some cross-block gathers deliberately emit logical columns to cap fragmentation.                         | Preserve dictionary lanes in compatible gathers and derived outputs with proven consumers. Verify fallback paths, then measure additional code-based consumers independently.     |
| Scales and GPU   | `ColumnarReadout` reduces used codes in logical first-use order for direct categorical fields. Both renderer adapters share a lazy dictionary-to-scale-ID binding. Shared scale resolution merges logical domains.                          | Centralize only the storage-dependent reads that still duplicate behavior. Verify shared scales across mixed representations, lazy revisions, and band or point viewport updates. |

The [benchmark record](tsne-dictionary-encoding-plan.md) documents the Arrow,
TSV, and ChromHMM results for
[#769](https://github.com/genome-spy/genome-spy/issues/769). The t-SNE results
justify preserving codes and testing eager conversion with its cost included.
ChromHMM gives useful correctness coverage and currently offers little reason to
add a specialized coverage or lookup implementation.

## Representation and ownership

- Keep
  [DictionaryColumn](../../packages/core/src/data/columnar/dictionaryColumn.js)
  as the physical storage type. Codes address the immutable dictionary attached
  to the lane. Preserve an empty string, a present null, an explicit undefined,
  and an absent field according to the ordinary logical read contract. Encode
  only complete, compatible lanes in the first implementation. A present null
  can use validity. Columns with absent cells, explicit undefined, mixed scalar
  types, or packed nested structures can use their existing storage.
- Preserve native dictionary IDs per lane and accept unused or duplicate
  entries. Logical operations reconcile values across dictionaries and honor
  selection order. Native dictionaries can change between batches or windows.
  Source codes, logical values, and stable scale IDs each keep their current
  identity.
- Put the bounded builder with Core column helpers. On an eligible parsed lane,
  check row count, cap distinct values and dictionary size while interning, pick
  the smallest suitable integer width, and abandon candidates that exceed the
  budget. Bound work and full-length allocation for early rejection. Use the TSV
  prototype's byte-code settings as benchmark inputs and set production budgets
  from eager and lazy measurements. Callers keep the original column on a
  rejected conversion.

- [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
  owns field hints and source sharing. The
  [publication adapter](../../packages/core/src/data/sources/sourcePublication.js)
  packs the file rows or accepts blocks, preserves file provenance and viewport
  coverage, and applies the shared builder once per accepted publication before
  branches settle. It can reuse an owned block when no column changes. Native
  format adapters continue to publish existing codes directly. A parser can call
  the shared builder earlier if profiling justifies fusing parsing and encoding.

The source implementation uses byte codes and caps attempted rows across the
publication. The initial budgets are two million rows for eager publications and
262,144 for a lazy window or Formula execution. High-cardinality columns can
reject before a full code buffer is allocated. Direct fields used by an indexed
Filter or Formula keep their ordinary representation when the encoder would
otherwise move that expression to its record fallback. Recheck the budgets with
the production replay.

Apache Arrow's
[dictionary layout](https://arrow.apache.org/docs/format/Columnar.html#dictionary-encoded-layout)
defines the validity and duplicate-entry cases for native input. DuckDB's
[observed-ratio storage selection](https://duckdb.org/2025/05/21/announcing-duckdb-130#internal-changes)
is a precedent for deciding from actual values. Core also uses downstream demand
because this layout matters to execution as well as storage.

## Hint collection and source rollout

1. **Collect hints from actual consumers.** Start with direct nominal or ordinal
   fields bound for inferred domains, categorical GPU IDs, or the existing
   single-field count kernel. Reuse bound scale accessors and count eligibility
   so hints follow resolved fields and real capabilities. A field can benefit
   from GPU IDs even with an explicit scale domain. Tooltip-only access and
   paths requiring custom normalization use the existing readers.
2. **Trace the bound field to its origin.** In the view binding, walk the known
   input relation through operators that preserve the lane, including Filter,
   row ordering, and direct Project aliases. Reuse each operator's resolved
   paths or expose the small field mapping needed by the binding. Stop at a
   computed field or an unresolved lineage boundary. Follow an existing side
   edge only when a consumer and its exact input field justify it. Keep hint
   routing at the binding boundary with no general optimizer or new authored
   transform. Merge compatible requests by source handle so sibling views share
   one prepared input.
3. **Apply hints on the next publication.** Snapshot the bound requests for each
   accepted source revision before packing or encoding its blocks. A late
   consumer reads the existing publication and can influence the next one. Keep
   existing window quantization, lazy cancellation, invalidation, and source
   ownership. Retired windows should release dictionaries with their column
   buffers. Avoid a source-wide vocabulary that grows as the user pans. Gate the
   built-in URL rollout at the reader selected by the existing format
   resolution. This keeps even explicitly formatted or extensionless Parquet on
   the current path while allowing the other readers to share the builder.

| Source family                                    | Implementation                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arrow IPC                                        | Keep the native string dictionary path and per-batch identity. Run through the same source publication and consumer tests as generated dictionaries.                                                                                                                                                                                                                                                                 |
| Built-in CSV/TSV, JSON, inline and named sources | Start with the shared adapter over parsed values so format rules remain in the reader. Encode nominated complete string lanes before branching. Cover named replacements and independently scoped URL sources. Use the same policy for eligible data already delivered as column blocks.                                                                                                                             |
| BigBed and Tabix-backed sources                  | Pass ready BigBed blocks and packed Tabix file rows through the same adapter. Use a ChromHMM state field and a nominated Tabix TSV annotation column as fixtures. Flat VCF fields can qualify under the same policy. In the [GFF3 example](../../examples/docs/examples/genomic-data/gff3-gene-annotations.json), feature type becomes a flat lane after Flatten and Project, so it is a candidate at that boundary. |
| Other lazy sources                               | Use the same publication contract. A categorical string field actually used from BAM can qualify after a fixture shows demand. Numeric signal, sequence, tile, and alignment payloads keep their existing numeric or structured storage. Internal axis, legend, and scale-group sources keep their current layouts in this rollout.                                                                                  |
| Parquet                                          | Keep the current reader and publication behavior in this rollout. Track native codes and dependency adoption in follow-up work.                                                                                                                                                                                                                                                                                      |

## Transform work

| Transform behavior               | Required work and gates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Share or reorder rows            | Use the current selection and lane-sharing behavior in Filter, Project, and compatible Collect, Stack, and Cross paths. Verify expressions, Collect sorting and grouping, picking, and ordinary row reads through the shared field readers. Preserve file identity, row order, and valid ordering metadata.                                                                                                                                                                                                                   |
| Gather or coalesce lanes         | Audit the existing gathers in Collect, Stack, MergeFacets, and other transforms that construct new blocks. Reuse the dictionary for gathered codes from a compatible lane. Keep the bounded logical gather for mixed layouts or conflicting dictionaries until a concrete consumer warrants re-encoding. Exercise mixed inputs with an ordinary first block and verify the block-count guard on interleaved same-file batches. General MergeFacets copy reduction stays in its separate work.                                 |
| Build a categorical field        | Give RegexFold a direct output path. It resolves captured labels from the participating file schema at runtime, before the output row loop, and can write their indices in existing order. A direct Project alias reuses its input lane. Use the shared bounded encoder on a materialized Formula result when downstream hints show reuse. Route these hints to the original producer and leave its inputs governed by their own consumers.                                                                                   |
| Consume categories in reductions | Retain single-field count and compare exact ordered groups for mixed plain and encoded blocks. Measure any proposed extension in a real consumer before adding it. For grouped Collect, Lookup, or categoricalCoverage, account for vocabulary mapping and allocation as well as the kernel. Preserve composite keys, defaults, null handling, output order, and ordinary grouping through existing logical reads. Use ChromHMM to verify coverage and lookup parity. Its previous result keeps specialized kernels optional. |

Code equality is meaningful within a common dictionary. Across dictionaries,
remap by logical value, including duplicate labels and equal labels at different
indices. Share the categorical bind/remap code only when two real consumers have
the same lifetime and semantics. The reducer that owns grouping and order also
owns its accumulators.

For RegexFold, use one vocabulary per resolved layout in a run and size codes
for that vocabulary. A direct emission path avoids first building the label
array. The FUSE replay supports using slots for single-field Collect over a
single block with a small dictionary. The same code buckets support sorting
within a group and retain the existing check for already ordered numeric rows.
Mixed-input grouping uses the ordinary reducer. For Formula, evaluate the
existing compiled expression as-is and attempt conversion only on the authored
output field. A parameter update can change vocabulary or return ordinary
values. Prove the derived path with a Formula output reused by a categorical
view and grouped count. An arbitrary expression or a projected alias can use the
normal logical readers throughout.

## Scale domain and rendering work

- Keep [domain planning](../../packages/core/src/scales/domainPlanner.js) and
  ScaleResolution responsible for contributors, explicit and inferred domains,
  and updates. Make
  [ColumnarReadout](../../packages/core/src/data/columnarReadout.js) the common
  logical contribution boundary. A direct dictionary scan resolves only used
  labels. A plain field or expression uses the existing block or row reader.
  Mixed sources still go through the same logical merge and sort rules.
- Cache unselected dictionary contributions by immutable column identity, as the
  branch already does. A filtered or reordered contribution uses its actual
  selection and logical first-use order. Add selection caching only if profiles
  show repeated work and the key captures the immutable column and selection.
  Viewport-sourced domains are continuous in the current grammar. A band or
  point viewport operates on the existing category ranks, so test category
  membership and stable IDs across updates without changing its geometry.
- Reuse
  [the renderer ID binding](../../packages/core/src/rendering/dictionaryIds.js)
  for WebGL and WebGPU. Bind storage once per block and map source codes onto
  the scale's stable indexer on first logical use. Test replacement
  dictionaries, equal categories from different source blocks, explicit domain
  order, and repeated updates with domain-inert contributors. Keep existing
  handling for values outside explicit domains, selections, legends, picking,
  tooltips, and export. Keep the decoder and categorical policy out of the
  renderer packages.

## Delivery sequence

1. **Encode eligible source publications.** Add the shared builder and
   field-to-source hints, starting with TSV/CSV and the existing t-SNE chart.
   Exercise ordinary, native Arrow, and generated dictionaries through the same
   logical read contract. Extend the same hook to BigBed and a Tabix-backed
   source, including multi-file windows and late view attachment. Tentative
   commit `perf(core): encode nominated source columns once per publication`.
2. **Preserve categories through transforms.** Add composition regressions for
   lane sharing and gathering, then keep codes in existing gathers where the
   layout permits it. Add direct RegexFold emission and bounded conversion of
   repeatedly used Formula output. Compare FUSE RegexFold and grouped Collect
   with ordinary labels, including preparation and output costs. Keep new
   consumer kernels gated on their individual measurements. Tentative commit
   `perf(core): retain categorical codes through columnar transforms`.
3. **Consolidate categorical reads and qualify the full path.** Finish mixed
   source, lazy domain, and renderer parity. Keep one logical readout path for
   category domains and one renderer ID translation wherever the same contract
   applies. Re-run timing and memory on both renderers and include the
   acceptance evidence with the change. Tentative commit
   `perf(core): share categorical domain and rendering bindings`.

Keep each milestone independently reviewable. Use the existing Arrow changeset
for the coherent improvement and update its wording to match the production
behavior that ships. Document the effect only where it helps users understand
the behavior of existing specs or sources.

## Verification and acceptance

- **Column and operator contracts.** Check code-width boundaries and budget
  rejection, empty lanes, null validity and duplicate/native labels, unused
  entries, same labels at different indices, and unchanged undefined/missing
  behavior and diagnostics. Exercise mixed encoded/plain data, a computed-field
  boundary, Project aliases, reordered and repeated selections, and cross-file
  provenance. Assert decoded rows and group order as well as dictionary identity
  on a path that promises preservation.
- **Headless loaded specs.** Exercise URL TSV and Arrow through Filter, Project,
  and Aggregate with shared categorical and explicit-domain views. Exercise
  BigBed and Tabix through adjacent and overlapping windows. Verify accepted
  coverage metadata, superseded requests, no reload or recode on late
  attachment, distinct scopes for identical URL text, named-source replacement,
  stable categories, and unchanged logical readbacks.
- **Browser and real workloads.** Rerun the t-SNE brush with a decoded and an
  encoded arm on both WebGL and WebGPU. Check exact bars, domain order, emitted
  picking and selection values, and stable colors across source revisions. Use
  the ChromHMM display and a Tabix annotation track to measure the incremental
  dictionary cost and payoff between accepted window and rendered frame. Use
  FUSE to decide whether derived dictionaries help grouped Collect. Include a
  mostly unique categorical ID and an ordinary numeric track as controls.
- **Measure the complete costs.** Separate parsing, hints, encoding, domain
  extraction, GPU preparation, and each touched consumer. Time total startup,
  new window completion, and relevant repeated operations. Measure peak and
  retained memory in separate runs. Compare decoded and encoded arms from the
  same input, projection, row order, and brush or window sequence. For a new
  code-based kernel also run encoded storage with the ordinary consumer so its
  independent effect is visible. Preserve the measured Arrow domain/count gains
  and keep production policy driven by consumer hints and bounded by the source
  data. A candidate that adds conversion or retention without a repeatable
  end-to-end benefit uses the ordinary path.
- **Repository checks.** Run focused Vitest coverage for loaders, operators,
  readouts, and scale domains. Run relevant Core browser specs, Core TypeScript,
  lint, and `npm run check:dataflow` when shared ownership changes. Review the
  release note for the final production diff.

### Derived categories in FUSE

The local FUSE BigBed replay read `chr1:1000000–1020000`, folded 1,736 input
records into 105,896 rows, and produced 61 sample groups. Node 26.8.1 ran three
processes with 17 measured trials per arm after warm-up. All arms produced the
same rows and group order. Timings start with the parsed block, include the
authored beta filter, and exclude BigBed I/O and drawing.

| Representation and grouping       | RegexFold, ms | Collect, ms | Full replay, ms |
| --------------------------------- | ------------: | ----------: | --------------: |
| Plain labels and ordinary Collect |          1.29 |        2.04 |            3.52 |
| Codes and ordinary Collect        |          1.23 |        2.20 |            3.53 |
| Codes and slot-based Collect      |          1.25 |        0.56 |            1.96 |

The FUSE bookmark replay also exercised the implicit Collect that groups by
`sample` and orders each group by `_start`. The 260 kb window produced 685,818
filtered rows across 61 sample groups. Across three Node 26.8.1 processes with
11 measured pairs each, the median of the process medians fell from 22.70 to
6.26 ms. Reversing the input selection forced sorting and reduced the median
from 31.64 to 13.61 ms. Both controls compared exact groups and physical row
selections. These timings cover Collect on the prepared input.

### Production TSV replay

The 1,500,131-row t-SNE fixture is a 79.9 MB TSV with 29 samples and one unique
ID per row. The runner measures the real publication path. It uses three
controls on the same spec and data: ordinary storage, encoded storage with
ordinary aggregation, and encoded storage with the production count kernel.
Chrome 158 on Apple M5 ran seven interleaved trials per arm and renderer after
warm-up. The wide rectangle had 28 measured updates per arm.

| Renderer and arm           | Startup, ms | Encode, ms | Nominal domain, ms | Point preparation, ms | Wide count, ms | Wide frame median / p95, ms |
| -------------------------- | ----------: | ---------: | -----------------: | --------------------: | -------------: | --------------------------: |
| WebGPU, ordinary           |       766.9 |            |               20.8 |                  21.6 |           28.1 |                 53.3 / 64.1 |
| WebGPU, encoded            |       749.9 |       16.2 |                0.5 |                   4.6 |           35.2 |                 60.9 / 69.5 |
| WebGPU, encoded with count |       746.7 |       16.4 |                0.5 |                   4.6 |            4.1 |                 48.1 / 65.0 |
| WebGL, ordinary            |       661.8 |            |               20.5 |                  76.6 |           25.3 |                 30.7 / 36.7 |
| WebGL, encoded             |       637.2 |       16.3 |                0.4 |                  56.2 |           30.9 |                 36.6 / 40.8 |
| WebGL, encoded with count  |       635.7 |       16.2 |                0.4 |                  56.2 |            4.2 |                 15.9 / 51.9 |

Hint discovery took 0.2 ms. Parsing still took about 340–347 ms. Encoding earned
back its startup cost in domain extraction and point preparation. The brush gain
came from the count kernel, and the wide-brush p95 on this run was slightly
higher on WebGPU and 15.2 ms higher on WebGL despite better medians. The
rejected-ID arm exercised the cardinality cap before encoding the sample lane,
then confirmed a late view could read the ordinary ID without refetching or
recoding the TSV. All arms checked first-use domain order, representative
logical row readback, exact counts, and clearing the brush. The count arm also
exercised a pointer brush.

Separate memory runs sampled JS heap plus backing storage through CDP. The
medians over three runs per arm compare ordinary storage with production
encoding and slot counting. Retained memory was measured after a forced GC.
These figures exclude memory owned solely by the GPU.

| Renderer | Startup peak, MiB | Brush peak, MiB | Retained, MiB |
| -------- | ----------------: | --------------: | ------------: |
| WebGPU   |     248.5 → 271.3 |   323.0 → 342.3 | 225.3 → 219.4 |
| WebGL    |     357.9 → 359.0 |   366.9 → 378.0 | 197.8 → 191.8 |

Chrome CPU profiles still put TSV tokenization and numeric conversion at the top
of startup work. The plain startup profiles sampled category indexing and domain
extension. The encoded profiles spent about 16–21 ms in the builder and reduced
those reads. Samples attributed to aggregate code during the brush series fell
from about 162 to 34 ms on WebGPU and 180 to 34 ms on WebGL. The remaining
filter and frame work limits the improvement users see.

### Lazy window replay

Headless Chrome with WebGL alternated between two overlapping windows. Each arm
had 12 recorded updates after warm-up. Timing covers the window request through
the next frame and WebGL fence. Both arms agreed on coverage, row counts, and
ordered state labels for each window.

| Track                  | Rows per window | Labels | Ordinary median, ms | Encoded median, ms |
| ---------------------- | --------------: | -----: | ------------------: | -----------------: |
| ChromHMM BigBed, chr14 |   50,695–51,359 |     15 |                24.1 |               22.3 |
| Synthetic Tabix TSV    |   10,000–10,001 |      6 |                15.6 |               16.1 |

The local replay does not establish a general lazy loading latency gain. The
budget keeps the conversion bounded, and new windows can release their
predecessors' dictionaries independently. Specialized ChromHMM coverage and
lookup kernels remain outside this change.

### Expressions over dictionary labels

The t-SNE Arrow fixture has 1,500,131 rows and 29 sample labels across three
blocks. The replay timed Filter and Formula over prepared blocks using
`datum.sample === sample` and `lower(datum.sample)`. Each of three Node 26.8.1
processes alternated the previous and per-label implementations for 11 measured
trials after warm-up. These figures are medians of process medians, in
milliseconds.

| Input and transform               | Previous | Per-label path |
| --------------------------------- | -------: | -------------: |
| Dictionary Filter, whole blocks   |    26.24 |           1.13 |
| Dictionary Filter, every 4th row  |     6.76 |           0.39 |
| Dictionary Formula, whole blocks  |    40.07 |           0.01 |
| Dictionary Formula, every 4th row |     8.55 |           2.68 |
| Plain-column Filter control       |     1.31 |           1.33 |
| Plain-column Formula control      |    18.23 |          18.09 |

The replay checked exact filter selections and formula values. Whole-block case
conversion shared the original codes. Selected formula blocks still materialized
their logical output cells. Separately, seeding the physical domain cache
removed a 0.12 ms first-read scan of the same sample values after adaptive
encoding. Selected domains still scan codes in logical row order.

## Simplify after correctness is established

1. Remove benchmark-only hint discovery and conversion injection once the
   ordinary table loader exercises the production implementation. Keep the
   benchmark's plain and encoded controls where they isolate measured costs.
2. Move duplicate layout dispatch to existing field/gather helpers or a
   per-block category binding. Keep specialized loops at the points where they
   reduce work. Compare the before/after code size with a focused diff and rerun
   the performance controls at each affected boundary. Preserve the ordinary
   fallback so rejected, unsupported, and existing plain columns retain their
   logical behavior.
3. Audit allocations and cache lifetime across source revisions and windows.
   Each encoded lane publishes one code view and references one dictionary.
   Share representations across blocks where identity and lifetime agree. Remove
   temporary feature switches and duplicated tests that only assert a discarded
   implementation path.

The production design can be undone by removing hint collection and the
publication builder hook. The Arrow reader and storage-agnostic consumers
continue to work with both existing dictionaries and ordinary columns. New
transform fast paths stay local so they can be dropped independently when
measurements fail to justify them.

The integration kept the existing domain merge and shared renderer ID binding.
They already handle ordinary and dictionary fields at the same boundary. The
mixed-source test checks shared domain order when a small plain source adds a
label to the encoded source's categories. The t-SNE runner now instruments the
production builder and hint discovery, and the prototype implementations have
been removed.
