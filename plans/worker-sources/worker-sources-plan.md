# Worker execution for high-priority sources

## Scope and ownership

Move expensive reads, parsing, generation and packing into the dedicated
worker already requested by a view. Only an explicit `execution: "worker"`
on the view declaring the primary source opts it in. Transforms still follow
their producer. Preserve the current default path, including the independent
BGZF decompression pool. Keep named data, inline data, guides, indexed FASTA,
TwoBit, external source plugins and lookup side inputs outside this change.
No automatic thresholds, shared worker cache, new syntax or renderer changes.

[ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
owns source identity, projection and graph endpoints. Give each explicit
worker its own source even for identical URLs. Keep ordinary URL sharing.
[Placement](../../packages/core/src/data/worker/placement.js) selects a
reader once, before loading. Use the existing worker, cancellation, error,
disposal and accepted-input protocol. Share parsing code between placements.
Keep scheduling, expressions, metadata publication and viewport acceptance
on the host. A source must also work without authored transforms.

[VegaFusion](https://vegafusion.io/about/how_it_works.html) separates
placement from the exchange of data and parameters. Here the existing
[worker region](../../packages/core/docs/architecture/views-and-dataflow.md#experimental-worker-execution)
already performs that partition. Keep intermediate tables resident to avoid
sending raw rows twice. A second worker pool would complicate file lifetime
and duplicate storage. Removing one format should affect its reader,
registration and coverage only. Keep the graph and renderers format agnostic.

## Milestones and acceptance

1. **Indexed text** — `feat(core): read Tabix, GFF3 and VCF windows in workers`.
   Adapt TabixSource to WindowReader. Open index, header and parser together
   and resolve chromosome aliases consistently. Send plain regions and parse
   options. Avoid a nested BGZF pool. Preserve file order, descriptor fields,
   sample projection and metadata, including empty windows. The existing
   one-block protocol must accommodate physical file boundaries. Exercise
   real BGZF/TBI fixtures through the binding with structured cloning, check
   parity and run the existing local suites. Review independently before
   proceeding. Update this plan if the review changes the design.
2. **Eager inputs** — `feat(core): generate sequences and load built-in URL formats in workers`.
   Resolve reactive parameters and URLs on the host. Send sequence bounds
   and field name, keeping large intermediate sequences in the worker.
   Preserve repeated-addition semantics. Share the eager file pipeline for
   gzip, descriptor order, progress, skip handling and projected reads.
   Custom formats including built-in overrides load locally. Supported
   downstream transforms can still use the worker. Verify replacements,
   source-only execution, local fallback, independent owners, failure and
   readiness. Document the placement rules and duplicate download tradeoff.
3. **Contact maps** — `feat(core): read Hi-C and HiGlass tiles in workers`.
   Keep scale and layout listeners, window planning and readiness with the
   tile sources. Isolate matrix I/O, decoding and packing from the view.
   Preserve bounded caching, mirroring, normalization, missing tiles and
   cancellation. Exercise the real sources with deterministic fixtures,
   comparing raster values, metadata and navigation with the local path.
   Update the source list and the existing experimental worker changeset.

## Challenges and integration

A window has a persistent file handle and an acceptance check after prefetch.
A URL load can replace an in-flight batch and a sequence can change during
parameter settlement. Neither needs a fake genomic interval. Tile sources
have two axes and reuse decoded matrices across windows. Moving caches may
change the cost of a hit. Decide cache placement and how to represent
multi-file results at the reader boundary. Resolve relative paths before
sending work to a worker hosted elsewhere. Format registration is local to
each JavaScript realm. Detect overrides by reader identity and avoid sending
functions. Never silently retry a failed built-in read on the host.

Check source-only and composed paths including Tabix to filter, large
sequence to aggregate, projected Parquet and panning a contact map. Ensure
a child with independent data stays local, exported tables reach collectors,
stale replies cannot publish and disposal terminates workers. Recheck BAM,
BigBed, BigWig and FigWig alongside new readers. Review all worker sources
independently, fix findings, then measure and simplify production code.
Run focused Vitest suites, Core type checks, dependency checks, lint, worker
bundle and release checks. Keep the reconciled plan on the branch for review.

## Decisions after plan review

- Choose local parsing for a custom format on each resolved load, including
  a reactive switch of format and a registered TSV override. A fixed region
  can consume ready local data or a resident result. Keep an authored worker
  transform active across the switch.
- Isolate the explicit primary URL at binding time. A lookup in the same
  view can reference an identical URL without acquiring that worker.
- Restrict window processing hooks to interval owners. Track the load
  signal for resident URLs too. Send the error phase separately because
  cloning an Error loses extra properties. Check request and processing
  diagnostics after replacing a URL.
- Preserve physical file labels, fields and empty files independently of
  the absolute fetch addresses required in the worker.

## Indexed reader checkpoint

Real fixtures exposed two requirements. GFF3 groups need the existing
`flatten` operator before record access. Worker placement now permits it.
Tabix windows can contain several files, so the accepted candidate carries
ordered blocks. File labels from the host apply only to single-block readers.
The indexed review also identified custom TSV overrides. Compare registered
reader identity against the same defaults as the URL path. Register overrides
after importing Core and before creating views. Live registry mutation is
outside the contract.

## Integration outcome

All three milestones landed together after the indexed checkpoint. The
second implementation review covered the new readers and BAM, BigBed,
BigWig and FigWig. Tests cover multi-file Tabix windows, a custom TSV reader
feeding an aggregate, GFF3 flattening, VCF projection, a million-value
sequence, Parquet range requests and contact map navigation. A Chromium
test exercises relative BED loading and aggregation in a dedicated worker.

- Eager inputs use a load request. Accepted input stays in the worker for
  transforms. A large sequence still has to fit in memory. Reject invalid
  bounds and steps that cannot advance, even on the main thread.
- The host keeps the tile cache and sends only misses to the worker. This
  preserves pan reuse and avoids transferring cached buffers on a hit.
  Matrix transforms pay for a return trip. A local table with no transforms
  takes the same short path for assembled tiles and custom readers.
- A normalization change exposed a timing issue. Flush viewport publications
  before signaling completion so readers cannot observe the previous matrix
  as ready. Keep scheduling and readiness on the host.
- Initialization waits for a replacement sequence or URL load when a
  parameter change cancels the first request. Restore the original URL
  after decoding so Parquet file labels retain their declared fields.
