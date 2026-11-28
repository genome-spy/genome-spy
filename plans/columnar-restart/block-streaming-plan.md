# Stream blocks through the standalone graph

Recover the ASCAT gains from bounded execution, generated expressions, and
numeric reduction on the ordinary columnar graph. Choose how to execute from
operator capabilities, graph edges, and guarantees of the current input. Leave
the authored transforms, scopes, and publication points in the logical graph.

[Current graph](../../packages/core/src/data/columnar/graph.js)
[Execution evidence](journal.md#streaming-and-direct-reduction-feasibility)

## Ownership and scope

- The standalone graph owns dependency resolution, execution, cache
  invalidation, and settlement. A block runner is private to that graph. A
  collector, published table, or produced parameter still receives the ordinary
  immutable publication after a successful settlement.
- Each transform owns its kernel and any storage or order proof it depends on.
  Share that kernel between block traversal and table traversal. Use
  capabilities such as emitting bounded blocks, mapping one block, or consuming
  blocks until the end of a facet. The graph chooses using these capabilities
  and edge ownership. Keep source decoding, spec matching, and renderer
  decisions outside that choice.
- The host expression compiler owns language semantics, helper context,
  diagnostics, and expression dependencies. The standalone binder owns column
  reads and the destination it binds. The only planned Core change is an
  internal compiler factory that the standalone harness can also use. The Core
  builder, row execution, and App stay outside this work.
- Asynchronous subgraphs remain follow-up work. Their declared input and output
  edges remain materialized revision boundaries. A private block traversal
  finishes synchronously within the settlement that started it.

DuckDB's small column batches and DataFusion's operator emission properties give
precedents for the operator boundary. GenomeSpy additionally needs stable
snapshot identity, independent replay, and failure origin across a live DAG.
[DuckDB execution](https://duckdb.org/docs/preview/internals/overview)
[DataFusion operator emission](https://docs.rs/datafusion/latest/datafusion/physical_plan/execution_plan/enum.EmissionType.html)
[Asynchronous subgraph boundary](engine-design.md#future-asynchronous-subgraphs)

## Milestone 1. Bind fields and compile block loops

Make preflight part of the existing Formula and Filter binding. After the graph
resolves input readiness and scoped dependencies, prepare each nonempty block
before allocating its destination. Reuse the compiled expression's field paths
and the ordinary binder to resolve readers, validate required cells, and choose
a kernel. Bind on the same blocks in the same order as today. Preparation and
execution share the chosen readers and scoped values for that block. The first
milestone uses the current graph and operator entry points.

Check required roots before selecting a generated kernel. When presence is
incomplete, use the authored expression over logical rows. The host checks
static reads in authored order within each row, including reads in branches that
short-circuit. Preserve computed, nested, and inherited field resolution.

Use the current input's guarantees at their actual scope. A declared field can
be absent on some rows. A dense column can contain more than one value type.
Presence on a selection applies only to that selection. Reuse a certificate only
while the immutable column, logical positions, and other facts it depends on
still apply. Where a certificate cannot answer a required-field check, the
ordinary binder checks the actual rows and reports the authored field name and
available fields. Value-type proof is a requirement for kernels that depend on
it. A generic generated loop over safely indexed columns uses ordinary
JavaScript semantics when the value type is unknown. An empty logical block
takes its existing path without binding unused fields. Keep additional
preparation local to the invocation until measurements show a reusable binding
is worthwhile.

Add an internal factory alongside the scalar evaluator. Generate the Formula
write loop and Filter selection loop from the same validated expression and
helper context. Bind fields, parameters, and facet metadata through the existing
column binder before evaluation. Execute the dense and selected loops in logical
order. Start with directly indexed inputs. Keep scalar evaluation for
whole-record or indirect reads and for hosts that supply only a scalar
evaluator. Preserve missing-field validation, error context, short-circuit
evaluation, repeated selection positions, and successful empty results.

Use the generated loops first with the current materialized graph and ordinary
output arrays. Check scale and selection helpers with the existing dependency
tests, and audit sparse selected Formula outputs, dynamic datum reads, and
throwing expressions. Compare missing fields and available-field lists after
source and selection changes. Include a missing static read in a non-taken
branch and a nested or computed read that returns undefined. Exercise a
replacement that changes a column's type and check binding and output parity.
Keep the row reference pinned in a separate checkout for runs that change the
compiler utility.

[Implementation and benchmark results](journal.md#bound-formula-and-filter-block-loops)

## Milestone 2. Sum certified numeric ranges in Aggregate

Use a dense Float64 measure lane as the first numeric guarantee. Keep the
existing grouping tree, file-spanning groups, and first-seen output order.
Accumulate in the same per-group value order as D3's sum, including zero, NaN,
and Infinity behavior. Select the path from the measure layout outside the row
loop. A fixed-width key gives one group lookup for the run. Only stronger
facet-wide proof could establish that a key occurs in one run.

Start with all-sum aggregates. Give each group a running total per distinct
input field. If a later block lacks the numeric guarantee, retain that group's
remaining values and process them in the ordinary emission pass, continuing from
the accumulated prefix. This preserves coercion order and the order of
floating-point additions. Replay the buffered suffix for each authored reducer
in order. Two sums over the same field can each invoke its coercion. Requests
containing another reducer use the existing buffered reduction. Share input
slots and grouping with that path. Check selected and repeated positions,
multiple facets and files, duplicate keys, typed then mixed then typed blocks
within one group and revision, coercion failure order, and cancellation.

Use existing typed sources to verify the kernel first. To measure it on ASCAT,
carry numeric operands through Cross and add typed generation for fully written
numeric Formula columns. Measure these changes separately. A writer that detects
a mixed result must preserve every already evaluated value and continue once per
row. Keep presence and unrestricted JavaScript Number precision. Avoid typing
every measure through a new per-row dispatch in Aggregate.

[Direct-sum and typed writer results](journal.md#direct-sums-over-dense-numeric-columns)

## Milestone 3. Stream a private, repeatable chain

The typed materialized graph is the control for this milestone. In the first
matched ASCAT runs, streaming saved retained storage and had no replay-time
advantage. Measure peak memory and use a workload that needs the reduction
before adding private streaming to the graph.
[Typed streaming control](journal.md#streaming-control-with-the-typed-kernels)

Start from the blocks of a materialized input or an operator that can emit
bounded blocks. Cross emits complete primary runs with its existing writer. If a
single run exceeds the block budget, use the ordinary table path. Formula,
Filter, and Project expose the same kernels they use for their table path.
Aggregate consumes blocks in facet order and finalizes one ordinary table, with
reducer state shared across all blocks in each facet. The first version streams
through private, single-consumer edges up to a sink that can finalize such a
table. Keep facet and file order, file metadata, selections, and successful
empty results.

Discover the chain by walking back from a finalizing sink through compatible
primary edges. Derive consumers from the graph's relation and endpoint bindings.
Keep the original handles and their dependencies available for diagnostic replay
and inspection.

Let a producer supply the facts that are already true of its output before it
emits data. Cross can derive field availability and numeric layout from the
accepted operands and the rows it actually crosses. Derive those facts from the
existing operand preparation. Cross validates foreign field homogeneity even
when the primary input is empty. Filter can preserve the types of surviving
values, and Formula can supply evidence for a field it writes. Propagate only
facts that a consumer can use for the same binding as in Milestone 1. Fields
depending on a computed path, a later expression result, or an unresolved
selection can be bound when their blocks arrive. Keep schema preparation with
the operators that own those facts.

Resolve the entry's primary and side inputs through the existing graph
dependency path. Inside the chain, require one primary input per stage and allow
direct `Graph.parameter()` bindings. Cut at side inputs, produced-value
dependencies, value outputs, custom readiness hooks, and unknown capabilities.
This keeps the current precedence when a primary or side fails and a produced
parameter could otherwise reuse its last accepted value. Preserve ordering facts
where the existing kernel can prove them. A change in block or selection
positions can drop exact group ends.

### Publication and replay

Treat collectors, named publications, value producers, side-relation consumers,
and shared relations as materialization points in the first implementation. The
graph tracks these uses from its existing bindings and updates the execution
choice when a consumer attaches or is disposed. Keep cached materialized results
on the ordinary dependency tokens. Cache a streamed result at the materialized
exit, keyed by the input publications and stable parameter tokens it consumed.
Keep partial blocks and reduction state local to one invocation. The cache for
each execution strategy records its own dependency signature. On a topology
change, validate any accepted terminal result against the dependencies it
actually consumed. Materialize a newly observed prefix independently. Recompute
with the revised execution choice when dependencies change, then release old
intermediate table caches for edges that become private. An unchanged terminal
retains its result identity.

A downstream-only parameter can make a previously streamed prefix worth
retaining. ASCAT's allele toggle changes a late Formula while gamma changes the
side input to Cross. The streamed prototype sped up both despite rebuilding the
private prefix. Also test a deliberately expensive prefix followed by a changing
predicate before considering extra checkpoint policy. Choose any checkpoint from
actual dependency identities and reuse. Check attachment and disposal on
unchanged inputs and after replacement, plus retained older snapshots.

### Exact failure behavior

Accurate unknown-field diagnostics are an acceptance criterion for both
generated expressions and streaming. Report the authored field name, the
transform that required it, and the fields available at the offending logical
row, using the host's spec location when available. Use the ordinary field
binder and its validation order so generated column names and chunk boundaries
stay internal. Preserve the distinction between an absent field and an explicit
`undefined` value, and validate only the rows the existing operator reads.

Preflight may identify a missing field ahead of execution. Advance producer
facts can decline streaming and select the ordinary path. Within a streamed
chain, ready boundary inputs can still lead to a later upstream failure or to an
empty Filter result. Publish the requiring operator's actual bind failure
through ordinary evaluation or diagnostic replay. The binder determines which
row and field to report.

The earlier binder could report a missing `a` on a later row before a missing
`b` on the first row. Presence checks now select the kernel and the authored
evaluator reports the first failure in logical row order. Streaming can still
evaluate a downstream chunk before an upstream failure.

Allow streaming only when the kernels can be safely repeated over captured
inputs. For ASCAT, establish facts on the small, immutable Cross operands.
`packRows` creates owned lanes but currently certifies only presence. Certify
numeric lanes as they are written or once when binding owned columns. Keep that
fact through the materialized Cross that builds the candidate grid. The
segment-side Filter leaves a selection, so the subsequent Formula outputs may be
physically sparse. Prove that the prepared foreign lanes are dense and numeric
while gathering the selected values. Carry the proof through scoring kernels
that read these lanes and write numeric values.

The expression binder combines direct reads and primitive parameters with the
host compiler's classification of supported deterministic operations. Use the
host's existing expression analysis and helper definitions. The ASCAT scorer
uses arithmetic, `min`, `max`, `round`, `pow`, and a conditional with a boolean
parameter. A column's array shape or presence certificate alone does not
establish ownership or type.

Keep observable helpers, unknown calls, live host reads, untrusted storage, and
arbitrary object coercion at an ordinary boundary. Establish ownership before
reading columns or facet metadata speculatively. Aggregate qualifies both keys
and measures before lookup or reduction, since object-key interning can invoke
coercion. Check the current revision, including replacements that change storage
or presence. If a chunk lacks a required guarantee, abandon the attempt before
running its unsupported kernel. Earlier private work remains safe to repeat.

If private execution fails, discard the attempt and let the existing evaluator
run the same logical nodes once over the captured boundary inputs. Use the
original per-operator table and validation boundaries for this diagnostic
replay. The ordinary graph decides the failure origin and precedence. Keep
observers, value publications, and graph result caches outside the scratch
attempt. A streamed failure followed by eager success indicates a parity bug and
must fail the comparative tests. Measure the failed-run cost on large inputs. If
repeatability or error parity cannot be established within the first slice, keep
that edge materialized.

Test both fault probes and a source replacement that removes a required field
from one selected row. Check the reported field, available fields, and failure
origin against the ordinary evaluator. Include a present `undefined` and a hole
outside the selection. Check a missing downstream field after a Filter that
keeps no rows, then change the Filter to keep the offending row. Also verify a
pending or failed side with an invalid downstream field, heterogeneous foreign
rows with an empty Cross primary, an independent successful sibling, and
recovery on the next revision. Compare two branches that share a producer with
two independent branches.

Tentative commit `perf(dataflow): stream blocks across private graph edges`.

The streaming change should be removable by deleting the private block runner,
its graph selection and cache bookkeeping, and capability wiring. The public
graph, table traversal, generated loops, and numeric reducer can remain.

## Acceptance before Core integration

- Compare current, bounded materialized, and bounded streamed runs with the same
  kernels. Measure codegen, typed writes, and direct reduction separately.
  Record fresh execution, gamma replay, allele-only replay, side replacement,
  peak live memory, and separately sampled GC. Use independent process controls
  for close timing. Use a durable harness in the private benchmark workspace and
  keep local fixture bytes out of the repo.
- Check ASCAT S96 and S100, a selected Cross graph with duplicate groups, and a
  graph with no Cross using the same map and reduce capabilities. Verify that
  all three actually stream. Check a mixed-reducer graph through the ordinary
  boundary. Use normal Graph entry points throughout and include ChromHMM as a
  neighboring workload.
- Retain stages with a repeatable net win and the behavior checks above. The
  scratch 26–29 ms is a reference for the combined mechanism. Record any
  remaining cost against the historical PoC without treating the historical
  replay as an equal comparison. Stop before migrating Core consumers.

[ASCAT verification](verification.md#ascat-gamma-adjustment)
