# Build range indexes in dataflow workers

[PR 3 of #900](https://github.com/genome-spy/genome-spy/issues/900) follows the
sorted exports in #903 and field domains in #905. Move the scan of sorted
intervals off the UI thread. Keep viewport queries synchronous and leave the
table, picking IDs and draw order unchanged.

## Prototype and decision

In Chrome with WebGPU (1600 × 950), the ONT example exposed its linearized
fields and finite hg38 zoom extent at the end of encoder initialization. On the
#900 zoom from 100 kb to chr6:36,580,307–36,580,356, the intermediate update on
the resident overview had four large interval builds. One run spent 10.5 ms in
those calls. Transferring their bin bounds via structured clone took 8 KiB of
array payload in total. Restoring queries over that data agreed with the
original lookups at bin boundaries. The measurements isolate index preparation.
Message decoding alone still took 43 ms.

[Flatbush](https://github.com/mourner/flatbush) also separates transferable
index storage from local queries. Keep Core's existing one-dimensional bins and
half-open query semantics. A spatial tree or a new format for the source columns
would add work without improving this contiguous draw-range contract.

## Ownership and scope

- Keep eligibility in `rendering/xIndex/markXIndex.js`. After encoders and
  navigation are bound in `data/flowInit.js`, register finite, field-based x/x2
  ranges for direct exports with the fixed recipe in `data/worker/placement.js`.
  Limit requests to distinct fields and known numeric semantics. Preserve the
  existing local sorted-point binary search, clamped and expression behavior,
  and fallback for later attachments.
- Build per nonempty facet on the packed, changed table in
  `data/worker/packTable.js`. Use the logical order of selected rows across all
  blocks, including repeated physical rows. Share the existing WebGPU columnar
  builder and single-bin optimization with the worker, with no view, renderer or
  scale imports on the worker side. Small inputs and incompatible or invalid
  data can take the existing local path. Keep field diagnostics on the host.
  Transfer fresh index storage only. Explicit scale domains can omit all field
  domain requests, so plan and pack indexes independently.
- Follow the domain contribution pattern. Associate prepared data with the exact
  immutable facet blocks by weak identity. Preserve that association as
  ColumnarReadout creates facet rows and Canvas materializes their array. A new
  publication or different selection must never reuse stale bins. Match fields
  and the live zoom extent at use time. Shared exports can use local fallback
  for unmatched requests. Store facet-relative ranges and apply WebGPU's current
  first instance at lookup, including after placement reorder. Canvas paint and
  software picking use zero-based row offsets.
- No changes to the spec, scale resolution, worker scheduler, GPU upload, WebGL
  vertex indexing, SVG traversal or table transfer policy. Removing the optional
  requests and replies must leave working local paths. Keep automatic projection
  (#815) separate. Avoid retaining views in installed recipes.

## Stages

1. **Completed. Separate bin storage from lookup.** Refactor
   `utils/binnedIndex.js` to finalize typed bin bounds independently of query
   closures. Keep the existing builder API for local callers. Verify actual
   transfer, offset queries, half-open boundaries, empty gaps, zero-width and
   long overlapping spans, and rejected input. Preserve the empty trailing
   sentinel at nonzero offsets. No user documentation changes.
   `refactor(core): separate binned range data from lookup`
2. **Completed. Prepare and consume worker indexes.** Share columnar
   construction, connect requests and accepted replies, reuse indexes in
   `webGpuMarkData.js` and `canvasXIndexManager.js`, and document ownership in
   Core's architecture notes. Exercise the real collector and worker transfer
   with multiple facets and files. Verify candidate parity, reordered offsets,
   explicit domains, changed extents, empty or replaced outputs and fallback.
   Keep Canvas, WebGPU, WebGL and SVG tests focused on their actual contracts.
   `perf(core): build facet range indexes in dataflow workers`

## Integration and review

The independent plan review called out explicit scale domains and empty gaps at
nonzero offsets. Tests now cover both. Implementation review found no blocking
issues. Its comparison with the previous implementation matched 16,530 queries,
including fractional and genome-scale domains. The first trimming pass brought
the net increase in production JavaScript from 96 to 85 lines.

A second pass reduced the branch to 16 net production lines by sharing point and
interval indexing and the checks for finite, increasing bounds. Each row updates
just its endpoint bins. The final scans propagate those bounds across the
intervening bins. All 2,880 generated indexes had identical bounds before and
after this change. The focused tests passed again.

Before the second pass, Chrome checks on the #900 zoom, followed by a small pan,
compared the same build with and without worker index requests. The sampled
candidate ranges matched for WebGPU and Canvas. Both reused all four large
interval indexes in the intermediate reply. Sampled picking ID lookups and SVG
export worked. The default locus also published both 279,648-row soft-clip
layers in WebGPU and cleared them on toggle-off.

| Intermediate reply with 617,829 logical rows  | Two instrumented WebGPU runs |
| --------------------------------------------- | ---------------------------- |
| Local build time with worker indexes disabled | 10.3 and 8.3 ms              |
| Worker build time with preparation enabled    | 11.0 and 11.6 ms             |
| Additional typed payload for the four indexes | 8 KiB                        |
| Host time reading the prepared message        | 38.0 and 39.1 ms             |

The worker pays a comparable scan cost before sending the reply. Keeping that
work off the UI thread is worthwhile during navigation. Total latency can still
be limited by table serialization, Canvas row materialization and GPU
preparation. WebGL can receive unused bins because requests are renderer
independent. An in-memory bundle check confirmed that the worker imports no
renderer or Vega scales. The 871 focused tests, Core type check, lint,
dependency and release checks passed. The existing worker changeset covers this
step.

Retain the plan for draft review and remove it before merge.
