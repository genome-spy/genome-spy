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
original lookups at bin boundaries. This measures the opportunity, not a
predicted end-to-end speedup. Message decoding alone still took 43 ms.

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

1. **Separate bin storage from lookup.** Refactor `utils/binnedIndex.js` to
   finalize typed bin bounds independently of query closures. Keep the existing
   builder API for local callers. Verify actual transfer, offset queries,
   half-open boundaries, empty gaps, zero-width and long overlapping spans, and
   rejected input. Preserve the empty trailing sentinel at nonzero offsets. No
   user documentation changes.
   `refactor(core): separate binned range data from lookup`
2. **Prepare and consume worker indexes.** Share columnar construction, connect
   requests and accepted replies, reuse indexes in `webGpuMarkData.js` and
   `canvasXIndexManager.js`, and document ownership in Core's architecture
   notes. Exercise the real collector and worker transfer with multiple facets
   and files. Verify candidate parity, reordered offsets, explicit domains,
   changed extents, empty or replaced outputs and fallback. Keep Canvas, WebGPU,
   WebGL and SVG tests focused on their actual contracts.
   `perf(core): build facet range indexes in dataflow workers`

## Integration and review

Repeat the #900 zoom and pan in Chrome with WebGPU and Canvas. Compare prepared
and local ranges, publication costs, transfer sizes, picking and SVG export.
Check the corrected soft-clip toggle. Confirm the worker bundle stays
renderer-independent. Review the diff, trim production lines, run focused tests,
type, lint and release checks, and retain this plan for draft review. Reconcile
and retire it before merge. Reconsider the approach if transfer overhead or
worker build time outweighs the avoided host scan.
