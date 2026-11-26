# Columnar dataflow restart

Build a standalone columnar engine, prove the Core and App transform contract in
Node, then replace the row executor in one Core cutover. The public
visualization grammar and supported embedding behavior are the compatibility
target. The earlier PoC demonstrated useful kernels and exposed the cost of
keeping different execution and publication paths alive in the same graph.

Start from row-based `master` at `d9c18e8fa`. Use the paused
`codex/columnar-dataflow-poc` branch as evidence and a source of reusable code.
[PoC references](poc-reference.md)

## Ownership

- The private `packages/dataflow` workspace owns column blocks, graph execution,
  transform modules, replay, and collector snapshots. It runs with Node inputs
  independently of Core and App runtime classes.
- The private `packages/dataflow-bench` workspace owns synthetic fixtures,
  differential checks, and performance drivers. It can use the existing Core row
  engine as a reference while the standalone engine is being built.
- Core owns spec elaboration, view and parameter scope, source loading and
  cancellation, scale policy, and rendering. It binds these to the graph. App
  owns cohort state, provenance, and sample grouping decisions.
- One input adapter packs existing source rows. Routine downstream consumers
  read columns. Row reads for picking and embedding are explicit methods on a
  settled collector snapshot. [Engine design](engine-design.md)

## Milestones

### 1. Build and review the first isolated slice

Run `Filter → Formula → Project → Aggregate` with two collectors in Node. Use
adjacent transform tests and the shared synthetic fixture. Bind actual GenomeSpy
expressions to column reads and parameter dependencies. Show replay and check
rows, columns, publication, and failure in focused fixtures.
[First slice](engine-design.md#first-slice)

Review the **implemented** code before continuing. Trace the fixture through
construction, execution, and publication. Inspect the module layout, expression
binding, storage ownership, and how branches attach and dispose. Compare the
code with the paused PoC's useful pieces and the problems documented in its
architecture review. Check whether layers, facets, scoped parameters, side
inputs, and scale and picking readers can fit through the proposed boundary.
Distinguish demonstrated behavior from assumptions that need a later Core probe.
Record findings with code references, address actionable issues, and revise the
plan where needed. Show the user the code structure, test fixture, and findings,
then pause for their review.
[Review references](poc-reference.md#first-slice-architecture-review)

Tentative commit `refactor(dataflow): establish the isolated columnar graph`.

### 2. Complete the isolated transform inventory

Port the remaining Core and App transforms in related groups. Reuse pure PoC
kernels selectively. Keep one operator module per transform and one ordinary
execution path. Add operator and composed cases as each group is complete.
Measure synthetic execution, replay, and ingress packing against the pinned row
reference. Finish the complete isolated acceptance checklist before starting
Core integration. [Verification](verification.md#isolated-acceptance)

Tentative commits by family, ending with
`refactor(dataflow): complete the isolated transform inventory`.

### 3. Prove the Core boundary after isolated acceptance

Use a test-scoped Core entry point to run the first graph with CSV and
`datasets.set()` through the same ingress adapter. Connect existing view
construction, scoped parameters, and output consumers within the probe. Verify
real replacement, domain invalidation, picking across two marks, and failure
isolated to a child. Use a small composed case with a derived side input to
verify revision and readiness. Review low-level extension compatibility here and
refine the interface before binding the remaining Core and App consumers.
[Core verification](verification.md#core-cutover)

Tentative commit `refactor(core): bind the isolated graph to Core`.

### 4. Verify and switch Core

On the restart branch, connect the remaining sources, render consumers, and App
provenance to the columnar graph. Validate the candidate with columnar execution
as its sole ordinary route and run the row reference from a separate pinned
worktree. Compare examples, public APIs, and end-to-end performance before
landing the switch. Fix costly handoffs, then land the columnar execution path
and row executor removal together. Record compatibility decisions, user-facing
migration notes where needed, and release impact before delivery.
[Core verification](verification.md#core-cutover)

Tentative commit
`refactor(core): replace row execution with the columnar graph`.

## Follow-up work

Add optimizer rules after the standard graph is working and measured. Use
operator and edge semantics for rewrites. A rule must preserve order,
dependencies, observable outputs, and replay on other graphs with the same
operator pattern. Measure native decoding, domain scans, viewport indexing, GPU
buffer layouts, and asynchronous subgraphs independently. Pull an optimization
forward only when profiling shows it is needed for cutover.

## Reading order

- [Engine design and first synthetic slice](engine-design.md)
- [Compatibility, synthetic benchmarks, and cutover checks](verification.md)
- [Pinned PoC evidence and candidate code](poc-reference.md)
- [Current Core graph and lifecycle](../../packages/core/docs/architecture/views-and-dataflow.md#dataflow-graph)
- [Current Core reactivity](../../packages/core/docs/architecture/reactivity.md#coherent-synchronous-updates)
