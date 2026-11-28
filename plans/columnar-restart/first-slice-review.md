# First-slice interface review

Milestone 1 exercises one graph in Node. The executable fixture builds
`Filter → Formula` with a detail collector and a `Project → Aggregate` summary
branch. It uses the existing GenomeSpy compiler for helper semantics, with the
column binder lowering literal `datum` reads to indexed column loads.

```sh
npm run fixture:first-slice -w @genome-spy/dataflow-bench
```

| Settlement                             | Detail scores in input order | Facet A total | Facet B total |
| -------------------------------------- | ---------------------------- | ------------- | ------------- |
| Initial input with cutoff 2 and gain 2 | 6, 12, 10                    | 18            | 10            |
| Cutoff 4                               | 12, 10                       | 12            | 10            |
| Gain 3                                 | 18, 15                       | 18            | 15            |

## Inputs, outputs, and ownership

| Boundary             | Contract                                                                                                                                                                                                                                                                        | Owner                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source               | A host sends an accepted ready table, pending state, or failure to `Graph.settle`. The graph labels the accepted result with its settlement revision.                                                                                                                           | Core owns requests, stale-result checks, decoding, and cancellation. The engine owns state and replay after submission.                                       |
| Table                | Ordered facets contain ordered blocks with file metadata. A file may span blocks and a facet may span files. An unfaceted empty input has one `null` facet with zero rows. An empty facet list means there are no facets.                                                       | The source adapter packs plain records or supplies valid native blocks. The engine preserves ordering and file or facet boundaries as each operator requires. |
| Parameters and sides | Each operator binds its expression names to scoped parameter handles and its side names to existing relation handles. One settlement can submit several updates together. The graph caches each operator result against the primary, side, and parameter revisions it consumed. | Core owns lexical scope and update timing. App owns cohort membership and provenance. The engine resolves these explicit dependencies before evaluation.      |
| Collector            | `settle` returns the changed collector states after the pass. `read` gives the current state. Ready snapshots carry `revision`, ordered `facets`, `rowCount`, and indexed `readRow`.                                                                                            | The engine owns settlement and snapshot storage. Core owns when to notify scale, render, and embedding consumers.                                             |
| Branch lifetime      | `dispose` removes the host's handles together and rejects a removal that would disconnect a surviving primary or side edge. Attachments reuse cached upstream results.                                                                                                          | Core or App tracks the handles each view or pipeline owns. The engine validates and removes those graph edges and caches.                                     |

`packRows` captures string-keyed own data fields, including the distinction
between missing cells and present `undefined`. It shares structural cell values
such as arrays, objects, and dates under the immutable-buffer convention. The
host submits replacement values in a new revision. Snapshot row reads give a
fresh record with the same cell values.

## Review findings and refinements

- **One path from input to publication.** The paused PoC had source and mark
  admission rules alongside separate region and `FlowNode` settlement. The
  standalone graph pulls reachable primary and side relations through the same
  evaluator and stages collector states before publishing them together. The
  interface review replaced an implicit missing source value with explicit
  readiness and failure states, and replaced a list of changed handles with
  their settled states. The fixture reads both outputs from this result.
  [PoC review](poc-reference.md#first-slice-architecture-review)
- **Failure follows the failed relation.** A child exception leaves its
  successful sibling readable, including after source replacement. Shared
  failure withdraws both snapshots, and both recover after a subsequent valid
  update. Previously handed-out snapshots retain their revision and data. A
  derived side relation follows the same rules for pending, failed, and ready
  empty results. This covers the publication difference from the paused CSV
  probe in an isolated graph.
  [Graph cases](../../packages/core/src/data/columnar/graph.test.js)
- **A physical file boundary survives a fork.** `UrlSource` emits file metadata
  per descriptor and `NamedSource` emits a file batch on replacement. The
  fixture retains both files in facet A on the detail branch while the summary
  reduces over the facet and emits new blocks. App's `MergeFacets` consumes
  sample facets and emits group facets in provenance order. The engine boundary
  carries that input and output shape, and the App pipeline can supply group
  membership as an explicit dependency when the operator is ported.
  [URL source](../../packages/core/src/data/sources/urlSource.js),
  [named source](../../packages/core/src/data/sources/namedSource.js),
  [App regrouping](../../packages/app/src/sampleView/mergeFacets.js),
  [App sample identity pipeline](../../packages/app/src/sampleView/sampleView.js)
- **Column readers can share storage.** Filter retains columns and adds a
  selection. Formula writes one result column. Project shares direct columns and
  gathers nested fields. Aggregate gathers measure values by group for the D3
  reducers. Snapshot creation builds a block-offset index and shares the output
  columns. Literal expression reads stay columnar. Expressions that observe a
  whole record or use a computed datum property materialize a record on demand.
  Measure these allocations with the later paired workloads.
- **Current output readers need column bindings.** Domain inference calls
  `Collector.getDomain` with row accessors. WebGPU packs facet batches in
  placement order. WebGL text counts characters before building vertices, and
  Canvas and SVG fetch rows for each facet through the shared immediate reader.
  Route these scans through the snapshot's blocks and logical selection order.
  Picking needs an index from output identity to the row in that revision.
  Bounded embedding reads can apply their scoped filter and limit before
  materializing selected rows.
  [Domain planner](../../packages/core/src/scales/domainPlanner.js),
  [WebGPU data](../../packages/core/src/rendering/webgpu/webGpuMarkData.js),
  [WebGL text](../../packages/core/src/rendering/webgl/marks/text.js),
  [immediate data](../../packages/core/src/rendering/immediate/markData.js),
  [picking](../../packages/core/src/genomeSpy/interactionController.js),
  [embedding reads](../../packages/core/src/view/viewMutationApi.js)

## Assumptions for the Core probe

- Use the real CSV and `datasets.set()` paths to confirm that Core can submit
  accepted blocks at its current request boundary and preserve physical file
  metadata. Check shared-prefix and independent-child failure through real
  collector observers and domain invalidation.
- Bind two views with the same parameter name to separate handles. Confirm that
  scale helpers can consume the scoped mapping or domain revision and settle
  with source updates in Core's existing reactive transaction. A change to
  placement can update the mapping while the domain stays fixed. Coordinate
  coverage and deferred requests remain decisions of the Core host.
  [Scale dependencies](../../packages/core/src/scales/scaleResolution.js)
- Attach a child that reads a derived side relation and remove a sibling that
  shares its source. Check invalidation, branch and subscription disposal, and
  which collector revisions appear in a real render update. Confirm that Core
  can elaborate named relations in dependency order before binding, including
  relations produced by auxiliary views.
- Use two marks with shared input to check ID lookup and scoped embedding reads
  against the same snapshots. Check whether whole-record expression results and
  embedding extensions rely on row identity across transforms or revisions.
  [Core reactivity](../../packages/core/docs/architecture/reactivity.md#coherent-synchronous-updates),
  [view lifecycle](../../packages/core/docs/architecture/views-and-dataflow.md#dynamic-view-lifecycle)
