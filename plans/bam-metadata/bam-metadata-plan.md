# BAM window metadata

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

Start with a frozen all-zero value so expressions can access fields immediately.
An empty result has zero counts and its actual span. Keep the last published
value while loading, on cancellation or load failure, and until the next
accepted source publication, even after source invalidation. A downstream
transform error does not roll back an accepted window. Do not feed metadata back
into the producing source's URL, window, or layout. Fetch budgets, index
estimates, automatic sampling, outer-scope writes and support for other formats
are outside this change.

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
