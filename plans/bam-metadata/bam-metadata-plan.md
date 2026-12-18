# BAM window metadata

## Final disposition for PR #874

All three BAM delivery steps and all six extension milestones are complete.
The decisions and verification below supersede the original task list.

- The nine formats share the opt-in parameter and atomic publication path.
  The seven single-axis formats derive `loadedDomain` and `windowSpan` from
  the accepted interval. Hi-C and HiGlass publish matrix statistics only.
- The final review confirmed the navigation and invalidation behavior. Panning
  replaces coverage directly. Expressions that also read the scale domain
  still react to viewport changes.
- In Chrome, read, base and CIGAR counts matched `samtools` at six positions
  and zoom levels on the NA12878 slice. The coverage expression matched the
  loaded interval, with one publication per navigation and no intermediate
  null. A 190-read cutoff allowed expansion at 173 reads and skipped it at 215.
- The 361 focused tests and Core checks passed. After simplification the
  change adds 236 net production lines, including 15 for loaded domains.
- Exact BigWig reduction levels remain outside this PR. The reader reports
  summary use, and a TODO records the missing information. No tasks remain
  for this branch.

## Contract

Genomic span alone cannot predict the cost of expanding reads. Let a view opt in
with `data.lazy.metadataParam: "bam"` on its BAM source. Expressions in that
view and its descendants can use the following read-only, non-persistent value
before filtering or sampling.

| Field          | Meaning                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| `readCount`    | Number of alignment records returned across all queried contigs, including secondary and supplementary records |
| `totalBases`   | Sum of stored query sequence lengths, including soft clips and bases outside the window                        |
| `cigarOpCount` | Sum of CIGAR operation counts, including long CIGARs                                                           |
| `windowSpan`   | Length in bp of the published linear interval, including prefetch                                              |
| `loadedDomain` | Linearized assembly interval of the published window, or `null` without coverage                               |

Start with zero counts and a null loaded domain. An empty result has zero counts
and its actual span. Keep the published statistics while loading, on
cancellation or load failure, and after invalidation. Single-axis window
metadata also exposes `loadedDomain`, the frozen, half-open interval in
linearized assembly coordinates. Use the same coverage as the dataflow
publication. Clear only this field on backing-data invalidation. Panning
replaces the interval directly with the next accepted window, including
prefetch. A downstream transform error does not roll back an accepted window. Do
not feed metadata back into the producing source's URL, window, or layout. Fetch
budgets, index estimates, automatic sampling and outer-scope writes are outside
this change.

## Ownership and timing

Reserve the local name before authored expressions bind in `view/view.js`. Use
the existing scoped base refs and read-only ownership rules in
`paramRuntime/viewParamRuntime.js`. Keep the writer private to the source path.
Reject name collisions, the reserved row name `datum`, and the option on
coordinate lookup side inputs in `data/transforms/auxiliaryData.js` so they
cannot write the primary source's parameter. Avoid importing the BAM reader
eagerly.

As with Vega signals, consumers use ordinary expressions. A source knows its
output before `ColumnarViewBinding` settles. A branch with an aggregate and a
values output can count rows, but a derived parameter would update after the
first filter pass. A headless probe observed two passes at a threshold crossing.

Use the accepted interval hook in `data/sources/lazy/bamSource.js`, after
`IntervalUrlSource` checks cancellation. Return the read chunks from
`loadWindow` and pack them in `publishInterval`. Compute counts from the BAM
record fields without decoding strings, even under field projection. Skip
counting when disabled. Stage the finished value and publish it with the packed
window in one synchronous `runInTransaction`. Handle row fallback and empty
input. Do not store pending statistics on the source across awaits.

`GraphRuntime` drains computed parameters before the binding settles pending
sources and parameters together. A filter using `bam.readCount` or an immediate
derived expression sees the matching value on its first pass. Effects and
collector observers see the settled pair. Raw invalidation callbacks may observe
intermediate writes. Transition targets update with the input and consumers see
the current interpolated value. Debounced parameters keep their published value
until the timer fires. Use immediate expressions for workload limits. No changes
to the scheduler, graph, renderers or existing specs.

## Delivery

1. **Reviewed plan** — `chore: plan atomic BAM window metadata`. Resolve scope,
   lifecycle and publication questions before implementation.
2. **Implementation** —
   `feat(core): expose BAM window statistics as a read-only parameter`. Include
   schema JSDoc, a Core minor changeset and focused headless tests using the
   actual loader and graph. Check first publication, replacements crossing a
   threshold in both directions, empty data, scope and ownership, cancellation,
   projection, and temporal behavior. Verify that no observer receives rows
   admitted by the old cutoff. Test the private NA12878 long-read spec with an
   in-memory override and the local indexed slice in Chrome. Compare statistics
   with independent counts and exercise panning and zoom. Run relevant Core
   checks and address independent review findings.
3. **Simplification** — measure production lines against `origin/master`, trim
   unnecessary abstractions and overlapping tests, then repeat affected checks.
   Commit worthwhile changes separately. Keep the plan for review until merge
   preparation.

## Extending metadata to other lazy sources

The BAM implementation and both reviews are complete. Extend the same
declaration, scope and transaction rules to other primary genomic sources. Keep
a stable shape per format, including an initial zero/false/empty snapshot. Use
the existing ready publication in `data/sources/dataSource.js` to write opted-in
statistics and submit data in the same parameter transaction. Source code
supplies format-specific fields synchronously. Count rows using lengths of
published blocks or chunks, and derive span from accepted coverage. Keep the
graph, renderers, and unrelated views independent of these fields. Only the
declaring primary source can supply metadata. Preserve the BAM shape. As with
the existing Vega-style expression approach, users can gate expensive transforms
immediately. Aggregating after publication would be too late. Exclude FASTA,
2bit, generated sources and an exact BigWig reduction level.

Each milestone extends specification JSDoc and the Core minor change note. No
migration is required. Verify with the existing source and binding suites.

1. `feat(core): publish BigBed window counts` — share atomic publication with
   BAM. Verify column and row counts, multi-file inputs and empty results. Count
   URL descriptors separately from the packed output files.
2. `feat(core): publish Tabix window counts` — expose row and file counts for
   TSV, GFF3 and VCF. Add separate GFF3 feature line counts before nesting, and
   VCF sample counts in descriptor order from headers. Verify real indexed
   fixtures, including nested annotations as in the GENCODE spec.
3. `feat(core): publish Figwig bin metadata` — include bin size, summary use and
   track count for foreground and background publication. Check prefetch, empty
   selection and raw/summary queries.
4. `feat(core): publish BigWig summary counts` — count summary files from reader
   results. Verify mixed raw/summary and single-file results. Leave actual
   reduction level as a TODO until the reader reports it.
5. `feat(core): publish Hi-C tile metadata` — report bin size, normalization,
   published tile and cell counts, including cached reads and missing tiles.
6. `feat(core): publish HiGlass tile metadata` — report zoom level, bin size,
   tile and cell counts, including mirrored positions. Check the resolution used
   by displays such as the SELL contact map overlay.

Run focused tests, Core type and schema checks, dataflow boundaries and release
checks. Review the combined change independently, especially cancellation,
atomicity, side inputs, and cost for opted-out sources.

## Verification

All six milestones are complete, with separate commits for TSV, GFF3 and VCF.
The combined source and binding suites passed, including a wider coordinate
lookup sharing the primary view, an immediate derived filter over mirrored
HiGlass tiles, and cached Hi-C windows after a failed normalization change. Core
type, schema, dataflow and release checks passed. The generated schema exposes
the option on all nine supported formats including BAM.

Independent review identified a compatibility issue for custom loaders. The
positional `DataSource.complete(false, error)` contract is preserved. Lazy
sources use `completeWindow` to supply optional metadata to the same
transaction. The BigWig reduction level remains deferred as planned.
