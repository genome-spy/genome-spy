# Isolated engine design

The module boundaries below are provisional. Evaluate and refactor the
standalone interface once the first graph works and before porting the remaining
transforms.
[Interface milestone](columnar-restart-plan.md#evaluate-and-refactor-the-engine-interface)

## Package layout

| Area                                                | Responsibility                                                                                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/dataflow/src/graph.js`                    | Build and run an inspectable graph with explicit primary inputs, parameter dependencies, side inputs, and output endpoints. Start with synchronous propagation. |
| `packages/dataflow/src/block.js` and `collector.js` | Hold ordered column blocks and publish settled snapshots with facet, file, readiness, and revision information.                                                 |
| `packages/dataflow/src/fromRows.js`                 | Convert plain record inputs at one ingress boundary.                                                                                                            |
| `packages/dataflow/src/transforms/`                 | Register one discoverable module per transform. Keep field binding, validation, and the column kernel together.                                                 |
| `packages/dataflow/src/expressions/`                | Adapt GenomeSpy expression parsing and evaluation to bound columns and parameter values.                                                                        |
| `packages/dataflow-bench/`                          | Generate seeded inputs, run both engines, and capture comparisons. Keep small algorithmic tests beside their engine modules.                                    |

Core will translate view specs into bound inputs, operators, and outputs.
Standalone tests build the same graph directly from in-memory data and existing
transform options. Use explicit dependencies for named inputs and parameters.
Core resolves scopes and supplies identities for the resulting bindings. The
engine owns topology and replay on that graph. Core can attach or remove a view
branch while leaving shared inputs and surviving branches live. Start with a
simple execution model and add caching where replay can reuse an accepted
publication. Keep the graph inspectable from input through output.

`branch` defines a fork. `publish` makes an accepted table available as a named
relation. `values` exports ordered values as a parameter output. They can use
the graph and publication mechanisms shared with ordinary transforms. Side
consumers track the revision they actually read.

## Blocks and publication

A publication contains ordered blocks with logical facet IDs and physical file
metadata. Several files may contribute to one facet. A file boundary supplies
input shape information. A facet boundary controls which logical rows a grouped
operator sees together. Batch segmentation may vary within either boundary.

Published buffers are immutable by convention. Reuse column buffers for
projection and other operators that leave those values intact. A selection
describes logical row order when that avoids copying. Start with ordinary column
arrays and the typed layouts required by the fixtures. Adopt more encodings when
they have a caller and measured value. A validated required coordinate can use
Uint32 when its range fits. Keep Float64 precision for general numeric
expression results and preserve missing-value distinctions where the contract
requires them.

The ingress adapter accepts plain JavaScript records with own enumerable data
fields. It captures the supplied field values into engine-owned output.
Supported structural values and ownership must be specified before dependent
transforms are ported. A caller changes a dataset by publishing a new input.
Sources can later supply native blocks through the same input interface.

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
membership as an explicit input. Tests pass deterministic values or services for
these dependencies. Core and App bind them during integration.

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
