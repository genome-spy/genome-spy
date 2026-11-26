# PoC evidence and code pointers

The original work is preserved on `codex/columnar-dataflow-poc`. Read the
documents at `e79ea68e3e77556ef3bd14a71fc10026b2577519` and inspect the
implementation at `82a287a81c62099662d98aabb2df375a71b2fc5d`. In a checkout with
those commits, for example:

```sh
git show e79ea68e3:plans/columnar-restart/architecture-review.md
git show 82a287a81:packages/core/src/data/columnar/dataFlow.js
```

The new branch starts from row-based `d9c18e8fa`, which includes ASCAT ratio
precomputation. `d1a28e6d5` remains the historical row benchmark base.
`5ed146299` is an earlier reference for ordered column publication and the
initial parity harness.

## Documents on the PoC branch

| At `e79ea68e3`                                        | What to use                                                                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `plans/columnar-restart/columnar-restart-plan.md`     | Restart decisions and intended scope                                                                                        |
| `plans/columnar-restart/integration-points.md`        | Row and PoC integration map, collector reads, and boundary ownership                                                        |
| `plans/columnar-restart/architecture-review.md`       | Independent review of the paused code, including the CSV failure probe                                                      |
| `plans/columnar-restart/experiment-lessons.md`        | Timing and parity evidence, including numeric storage and domain scans                                                      |
| `plans/columnar-restart/prior-art.md`                 | Primary sources for Vega, VegaFusion, Mosaic, Arrow, DuckDB, Polars, and DataFusion, with practices applicable to GenomeSpy |
| `plans/columnar-dataflow-poc/expressions-plan.md`     | Generic Filter and Formula, expression compilation, and benchmarks                                                          |
| `plans/columnar-dataflow-poc/grammar-parity-plan.md`  | Kernel and binding inventory, cases, representation experiments, and viewport results                                       |
| `plans/columnar-migration/columnar-migration-plan.md` | Browser and headless parity, example inventory, cold and warm timings, and remaining gaps                                   |
| `packages/dataflow-bench/README.md`                   | Existing dataset drivers and pinned row comparisons                                                                         |

## Candidate code at `82a287a81`

- `packages/core/src/data/columnar/block.js`, `publication.js`, and
  `rowAdapter.js` illustrate storage, file and facet metadata, and the row
  boundary. Keep the work needed by the new snapshot contract.
- `packages/core/src/data/columnar/dataFlow.js` and `compileDataflow.js`
  illustrate a small executor over bound operators and explicit dependencies.
- `packages/core/src/data/columnar/expressions/` contains column-aware
  expression binding and loops. Trace its dependencies on Core and extract
  shared expression semantics as needed.
- `packages/core/src/data/columnar/operators/` contains reusable kernels for
  later transform families. Extract a kernel with the tests and behavior its new
  transform needs.
- `packages/dataflow-bench/src/harness/coreRows.js` shows how to drive the row
  implementation in Node with synthetic data and parameters. Its current
  single-input assumptions need review for the new paired harness.
- `packages/core/src/data/columnar/regionPlan.js`, `columnarRegion.js`,
  `facetRegion.js`, and neighboring plan files show where the PoC accumulated
  competing execution paths and admission rules. Use them to understand which
  constraints were real, such as source shapes and consumer readiness.

Check provenance and license compatibility before carrying over externally
adapted code. Preserve the source and notice where the old implementation
identifies one.

## Shared columnar performance

At `e79ea68e3`, these PoC logs identify work to remove from the restart's
ordinary execution path.

- `plans/columnar-dataflow-poc/expressions-plan.md`, **Compiled block loops**.
  The generic expression results motivate binding columns and scoped values
  outside row loops. The recorded gains include the PoC's compiled loop
  variants.
- `plans/columnar-dataflow-poc/grammar-parity-plan.md`, **Merge and publication
  profiles** and **Selection retention results**. Row packing and reconstruction
  dominated parts of the handoff. Repeated reads of a large permutation made
  retained selections more expensive, and direct indexed fills reduced the cost
  of an existing collector operation.
- `plans/columnar-restart/experiment-lessons.md`, **Which representation choices
  earned their keep** and **Integration lessons**. Reuse immutable columns,
  preserve logical order and physical provenance, and measure at the boundary
  where consumers read the result. The region design records how
  workload-specific admission multiplied execution paths.

## First-slice architecture review

Trace a concrete execution through the new package and compare it with the
paused architecture review. Keep the useful properties of immutable blocks,
explicit side revisions, order and facet metadata, and bounded reads. Check
whether the same graph owns execution, replay, and publication across ordinary
sources and collectors. Look for source or mark admission deciding what
executes, parallel schedules, and bulk row materialization before the host needs
it. Where a concern remains uncertain, identify the real Core scenario that will
test it after isolated acceptance.

The prior CSV probe using shared and independent reductions is useful because it
shows a consumer-visible publication difference. Compare that with incidental
differences in error order or record access. Use the pinned prior-art note when
evaluating alternatives to graph, block, or publication design.
