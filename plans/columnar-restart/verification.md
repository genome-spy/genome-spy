# Compatibility and verification

## Reference behavior

Use the row engine at `d9c18e8fa` as the reference for the isolated phase. Pin
transform names and supported options from its grammar and App registrations.
Review subsequent Core changes when preparing the cutover. The public grammar,
documented embedding behavior, and requirements of supported examples and
callers define the compatibility target.
[Transform grammar](../../packages/core/src/spec/transform.d.ts)
[App transform registry](../../packages/app/src/app.js#L66)

Compare values and field presence, meaningful order, facet membership and
grouping, and identity where selection, picking, or lookup consumes it. Check
ready-empty results, parameter and side-input updates, and publication after
failure or recovery. For random behavior, check documented properties and
reproducibility guarantees. Those properties can be preserved with a simpler
sampling algorithm.

Classify a mismatch before implementing compatibility work. Use the documented
rule or a small supported example that shows its effect on a consumer. Close
incidental differences with a brief rationale. Examples include exact ordering
between internal callbacks, which of several invalid inputs errors first, and
behavior of getters, setters, or proxies on unsupported input objects. Keep
failure paths that change which successful publications are readable in scope
when a consumer relies on them.

## Transform inventory

Each entry below starts pending on the restart branch. Mark it covered when it
runs in the common columnar graph and its supported behavior is exercised. Keep
a focused case for distinct semantics and reuse composed cases across operators.
Add an explicit scope decision if an entry or mode is deferred.

| Area                                         | Entries                                                                                                                                                                      | Representative contracts                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| First slice                                  | `filter`, `formula`, `project`, `aggregate`                                                                                                                                  | Bound expressions, replay, projected fields, reducers, grouped order, and fan-out                                                        |
| Graph, grouping, and identity                | `branch`, `publish`, `values`, `collect`, `identifier`, `sample`, `mergeFacets`                                                                                              | Derived and parameter output, file and facet identity, sorted output, observable row identity, sampling properties, and regroup          |
| Relational, grouped, and interval operations | `lookup`, `coordinateLookup`, `cross`, `window`, `joinaggregate`, `stack`, `coverage`, `categoricalCoverage`, `pileup`, `setIntersection`                                    | Side revisions and coverage, same-file lookup, ties and window frames, stack offsets, weighted and categorical half-open interval sweeps |
| Shaping and genomics                         | `flatten`, `flattenDelimited`, `flattenSequence`, `flattenCompressedExons`, `flattenCigar`, `alignmentMismatches`, `regexExtract`, `regexFold`, `linearizeGenomicCoordinate` | Parent order, nested and missing values, row expansion, CIGAR and exon coordinates, offsets and coordinate range                         |
| Layout and display preparation               | `dendrogram`, `displace1d`, `displace2d`, `axisLabelLayout`, `filterScoredLabels`, `measureText`, `packLegendLabels`, `truncateText`                                         | Text metrics and viewport inputs, deterministic layout, label ordering, and published auxiliary output                                   |

Use hand-checked fixtures for small edge cases. Use the row engine for paired
output comparisons on seeded data. Exercise graph-level behavior through the
same registry and publication API used by the benchmark. Keep equivalence
comparisons aligned to the rule above when a row result contains an incidental
artifact.

## Isolated acceptance

- [ ] The engine runs in Node without Core or App runtime classes. A graph dump
      or the executable graph is enough to identify nodes, dependencies, and
      collector outputs.
- [ ] Every in-scope transform or graph operation runs through one columnar
      graph and has passing correctness coverage. Ingress is the normal place to
      pack rows and output snapshots are the explicit place to read them.
- [ ] Composed tests cover input replacement, file and facet boundaries,
      fan-out, parameter replay, side-input replacement, successful empty
      publication, shared and independent failures, and recovery. Observers see
      settled publications.
- [ ] The benchmark harness records paired measurements for the workloads below.
      Record the machine, Node version, fixture seed and size, and both engine
      revisions. An unexplained semantic mismatch blocks acceptance. Performance
      measurements establish the baseline for integration.

### Synthetic benchmarks

| Pipeline                                              | Vary                                                         | Replay to measure                    |
| ----------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------ |
| Filter, Formula, Project, and grouped Aggregate       | Row count, filter selectivity, group count and skew          | Threshold and formula parameter      |
| Facet merge, categorical coverage, scoring, and Stack | Sample and group counts, interval overlap, state cardinality | Regroup and window-sized replacement |
| Nested Flatten or CIGAR expansion and collection      | Records per batch, expansion per record, facet size          | Source replacement                   |

Separate prepared-input execution, warm replay, and ingress packing. Use the
same logical inputs and verify output outside timed runs. Prepare row inputs and
typed blocks before the execution timer. Time row packing separately for a
supported record-array input. Warm up both arms and alternate run order. Report
medians and variability. Profile a representative case when time moves between
stages or allocation patterns change. Keep benchmark commands and fixtures
repeatable from both revisions. The pinned row harness can run from a separate
worktree once Core is switched. The isolated phase has a correctness gate and a
measurement requirement. The end-to-end speed gate applies at cutover.

## Core cutover

Begin once isolated acceptance and the first-slice user review are complete.
First prove that a small Core integration behaves coherently on CSV and
`datasets.set()`. Check parameter changes, a derived side relation, replacement
and failure, collector-driven scale updates, and independent mark identities.
Keep source lifecycle and publication boundaries explicit.

Before switching Core, verify:

- The full pinned inventory under `examples/` renders identically for
  deterministic inputs on its supported renderers. Compare within the same
  renderer and use the repository's existing checks for visual or structured
  output. Control clocks where needed. Check random examples against their
  documented behavior.
- Representative interactions work through the same graph. Cover ASCAT gamma
  replay, ChromHMM window replacement and regrouping with provenance restore,
  DynSeq, HG002 picking, GFF3, DepMap, and PISA.
- File and native column inputs meet the pinned row baseline in relevant
  end-to-end operations. Measure object-array input for practical
  responsiveness. Compare decode, packing, execution, publication, geometry,
  upload, and ready frame where measurable. Repeat paired controls if variation
  obscures the result. Use the same data and environment in both arms.
- Old source and extension imports have an explicit disposition. Exercise any
  supported compatibility adapter at its boundary and verify that ordinary
  execution uses the column engine. Document any visible compatibility change
  before release.

See the [pinned evidence](poc-reference.md) for the original fixture inventory,
known parity exclusions, and performance measurements.
