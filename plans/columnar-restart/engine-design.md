# Isolated engine design

The module boundaries below are provisional. Evaluate and refactor the
standalone interface once the first graph works and before porting the remaining
transforms.
[Interface milestone](columnar-restart-plan.md#evaluate-and-refactor-the-engine-interface)

## Package layout

Core packages the engine's source under `src/data/columnar`. The private
[`@genome-spy/dataflow` entry](../../packages/dataflow/src/index.js) re-exports
that source for standalone Node execution. Core-relative specification imports
are type-only. Engine execution depends on the inputs and services supplied by
its host.

| Area                                                          | Responsibility                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/data/columnar/graph.js`                    | Build and run an inspectable graph with explicit primary inputs, parameter dependencies, side inputs, and output endpoints. Start with synchronous propagation. |
| `packages/core/src/data/columnar/block.js` and `collector.js` | Hold ordered column blocks and publish settled snapshots with facet, file, readiness, and revision information.                                                 |
| `packages/core/src/data/columnar/fromRows.js`                 | Convert plain record inputs at one ingress boundary.                                                                                                            |
| `packages/core/src/data/columnar/transforms/`                 | Register one discoverable module per transform. Keep field binding, validation, and the column kernel together.                                                 |
| `packages/core/src/data/columnar/expressions/`                | Adapt GenomeSpy expression parsing and evaluation to bound columns and parameter values.                                                                        |
| `packages/dataflow-bench/`                                    | Generate seeded inputs, run both engines, and capture comparisons. Keep small algorithmic tests beside their engine modules.                                    |

Core will translate view specs into bound inputs, operators, and outputs.
Standalone tests build the same graph directly from in-memory data and existing
transform options. Use explicit dependencies for named inputs and parameters.
Core resolves scopes and supplies identities for the resulting bindings. The
engine owns topology and replay on that graph. Core can attach or remove a view
branch while leaving shared inputs and surviving branches live. Start with a
simple execution model and add caching where replay can reuse an accepted
publication. Keep the graph inspectable from input through output.

`branch` defines a fork. `publish` makes an accepted table available as a named
relation. `values` exports ordered values as a parameter output. Operators can
bind produced values or host-supplied parameters. The graph evaluates the
producer before its consumer, reuses the previous accepted value on pending or
failed production, and preserves the publication revision for equal values.
Settlement reports changed collector states and value output states. A value
output reports both the latest producer state and the accepted publication. Side
consumers track the relation revision they actually read.

## Future asynchronous subgraphs

`Graph.settle()` settles the publications available in one synchronous pass.
Preserve that contract when a subgraph runs on a worker, GPU, or remote server.
An asynchronous subgraph has declared primary and side relations, scoped values
or host-service dependencies, and output endpoints. Keep these edges visible to
the owning graph. The host owns dispatch, transport, cancellation, and backend
resource lifetime. The engine owns dependency readiness and acceptance of
results. Explicit dataset and signal boundaries have a precedent in VegaFusion.
[First-slice graph](../../packages/core/src/data/columnar/graph.js)
[VegaFusion communication plan](https://vegafusion.io/about/how_it_works.html)

- **On invalidation**, the affected outputs become pending for a new invocation
  in the same settlement. Pending or failed upstream dependencies propagate
  through the ordinary graph rules. Independent branches can still publish. When
  the required inputs are ready, the host can dispatch work from their accepted
  column snapshots and scoped values after settlement. For a debounced consumer,
  a newer value becomes an execution dependency when fresh input triggers work
  or the timer admits replay. A value awaiting replay leaves the current
  invocation eligible to publish.
- **On completion**, submit the outputs together in a later settlement. Apply
  the pass's input updates before accepting a result or error. Check that the
  subgraph instance and the invocation using those dependency revisions are
  still current. Unrelated settlements can advance independently. Supersession
  and disposal invalidate the old invocation even if the backend finishes it.
  Downstream tables use ordinary ready, pending, and failed states. Successful
  empty tables are ready. `values` retains its last accepted value on failure
  and suppresses equal values through its usual publication rules.
- **At the storage boundary**, preserve logical row order, facets, required file
  metadata, and field presence. A backend may copy, serialize, or transfer
  buffers it owns. Shared input buffers and previously handed-out snapshots
  retain their storage. A device-resident result can stay on the device for
  device consumers. A CPU reader that needs those values requires an explicit
  readback boundary before synchronous snapshot reads.

For the isolated transform inventory, keep dependencies and publication
explicit, including `publish` and `values`. Operators use the synchronous path.
The host interface for dispatch and targeted waiting, transport formats, and
subgraph selection can be designed with the first asynchronous workload.
[Deferred replay](core-dataflow-boundary.md#host-inputs-and-graph-ownership)
[Future verification](verification.md#future-asynchronous-subgraphs)

## Blocks and publication

A publication contains ordered blocks with logical facet IDs and physical file
metadata. Several files may contribute to one facet. A file boundary supplies
input shape information. A facet boundary controls which logical rows a grouped
operator sees together. Batch segmentation may vary within either boundary.

Published buffers are immutable by convention. Cache successful presence and
uniqueness checks by the identity of the column or selection they validate. The
same selection can serve several consumers even when columns change. Reuse
column buffers for projection and other operators that leave those values
intact. A selection describes logical row order when that avoids copying. Start
with ordinary column arrays and the typed layouts required by the fixtures.
Adopt more encodings when they have a caller and measured value. A validated
required coordinate can use Uint32 when its range fits. Keep Float64 precision
for general numeric expression results and preserve missing-value distinctions
where the contract requires them.

The ingress adapter accepts plain JavaScript records with own enumerable data
fields. It copies field values into engine-owned columns. Nested cell values
follow the ownership rules below. A caller changes a dataset by publishing a new
input. Sources can later supply native blocks through the same interface.

Each collector exposes a read-only snapshot after successful settlement. It
holds columns and the information needed for indexed reads. Scale and renderer
bindings consume the ordered blocks. A method such as `readRow(index)`
materializes a record from that snapshot for picking or tooltips. Add bounded
bulk reads where a supported embedding API requires them. Identity lookup and
row access use the same snapshot revision.

Core controls request lifetime and decides which results reach the graph. A
successful empty input settles as ready with zero rows. A pending or failed
revision must not look like an accepted publication. Exercise independent branch
completion and recovery in focused graph tests. Use the host transaction
boundary for coherent parameter and source updates when Core integration starts.

## Ordering guarantees

An operator can certify a property of the logical rows in a published facet,
across block and file boundaries. The facet identity scopes the guarantee to
that immutable publication. An operator creating a new facet explicitly
preserves the facts its output still satisfies. A subsequence preserves both
order and contiguity. Writing a key drops the affected fact. Each consumer
checks its current input, including after replacement and replay. An eventual
asynchronous boundary can transfer or re-establish the same guarantee on the
receiving publication.

The engine distinguishes finite numeric order on a field from contiguity of a
complete grouping tuple with primitive values. Contiguity means each tuple equal
under SameValueZero occupies one logical run. Collect can reuse a facet when its
numeric sort matches a guarantee and no regrouping is requested. The categorical
coverage sweep can certify ascending linear starts and contiguous span tuples.
When coordinates can restart at chromosome boundaries, the contiguous tuple must
also identify the chromosome.

A producer that emits the runs can also publish their exclusive logical row ends
across all blocks. Stack and the shared Window and JoinAggregate operator
consume exact matching tuples through the same group iterator. Group ends
require the same logical row positions. Formula and Window can forward them when
their writes leave the keys intact. A Filter that removes rows keeps the weaker
contiguity guarantee. These decisions use the current facet's published facts
and each operator's local effects.

An immutable column can also certify fixed-width physical runs of one primitive
value. A consumer can reuse a group lookup within each run when the block has no
selection and every direct grouping column certifies the same width. The same
tuple can occur in separate runs. Aggregate keeps the usual group identity and
first-seen output order across runs and blocks.

Order constraints attached to data are sufficient for these runtime decisions.
Removing an operator from the graph would require a guarantee across future
publications and a check of its other observable effects. Defer graph rewrites
and relationships between different key tuples until a measured use needs them.
[DataFusion ordering analysis](https://datafusion.apache.org/blog/2025/03/11/ordering-analysis/)

## Nested data

Milestone 1 stores ordinary nested objects, arrays, and dates as values in
column cells. The ingress adapter copies top-level fields and shares structural
cell values under the same immutability convention as typed buffers. A row read
returns a fresh top-level record. The Core embedding boundary should apply its
existing copy semantics when it hands out detached records.
[First-slice ownership](first-slice-review.md#inputs-outputs-and-ownership)
[Embedding copy](../../packages/core/src/data/copyDatum.js)

Keep that representation for input that already works as cell values. Add
structural columns with the nested transforms in the isolated phase. Start with
the PoC's two layouts:

- A **struct** holds one aligned column per field. A path such as
  `attributes.gene_name` can bind directly to a child column.
- A **list** holds offsets into child values. Optional child indices allow
  repeated links to share the same stored child. A list can contain structs, and
  a struct field can itself be a list.

Use one expansion path for named `Flatten` fields from either representation.
Adapt raw arrays to an offset reader when Flatten needs them. Expand one level
at a time in logical parent order, carrying inherited fields and any requested
child index. Parallel lists follow Core's first-list cardinality and null
padding rules. Use the same field binding for `Project` and expression reads
where their grammar overlaps. Preserve missing, null, and empty values where a
supported reader distinguishes them.

Use a small GFF3-shaped fixture to exercise root-array Flatten, then
`child_features` expansion and nested attribute reads. Packed features can store
forward links by index so shared children retain each logical occurrence.
Preserve authored identifiers and attributes that consumers read. Parser back
references and nested object identity need a concrete compatibility case before
they become part of the engine contract.
[PoC nested implementation](poc-reference.md#candidate-code-at-82a287a81)
[Existing GFF3 example](../../examples/docs/examples/genomic-data/gff3-gene-annotations.json)

A snapshot row read can traverse the selected struct fields and list range on
demand. Keep the packed columns as the source of those values. A GFF3 packer can
initially consume the existing parser output. The core nested operators work
from the same layouts with synthetic inputs, so real decoders and their
performance stay in the later integration phase.

## Expressions and host services

Use the existing expression syntax and shared semantics. Start from the PoC
column binder and extract only the parts the standalone engine needs. Bind field
readers and resolve parameter references outside the row loop. Share the binding
between Filter and Formula while keeping their transform modules separate. Begin
with field access, comparisons, arithmetic, parameter changes, and meaningful
error cases in the synthetic fixture. Add the full supported expression behavior
as the inventory is completed. Bind reactive scale helpers to a scoped host
mapping and its invalidation dependency. Check a representative whole-record
expression against the compatibility target before carrying over the PoC
binder's restrictions. Keep supported behavior in the same executor.

Genomic linearization can take assembly lengths and chromosome offsets. Text and
layout operators can take metrics and geometry. Coordinate lookup takes a
settled side relation with its covered domain. App supplies `mergeFacets` group
membership as an explicit input. Its group size travels with the output facet,
including members with no rows. The App binding can resolve the documented
`sampleCount` expression name from that facet when preparing aggregate-track
expressions. Tests pass deterministic values or services for these dependencies.
Core and App bind them during integration.

## First slice

Run one source through Filter and Formula, then observe a detail collector and a
summary branch through Project and Aggregate.

```text
source → Filter → Formula ┬── detail collector
                          └── Project → Aggregate → summary collector
```

Give facet A signal values `1, 3` in file A and `6` in file B. Give facet B
signal `5`. Filter with `datum.signal >= cutoff` and compute
`score = datum.signal * gain`. Project the score in the summary branch and sum
it per facet. With cutoff 2 and gain 2, expect detail scores `6, 12` and `10`,
and summaries `18` and `10`. Changing cutoff to 4 leaves summaries `12` and
`10`. Changing gain to 3 then gives `18` and `15`. Preserve the detail output
and file boundaries as the shared stages replay.

Use focused graph cases for subsequent source replacement, successful empty
results, side dependencies, and isolated child failure. Tiny test operators can
exercise graph behavior while the first slice has four production transforms.
This lets the review trace the core mechanisms directly.
