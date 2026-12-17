# Bin transform

Add a columnar transform that appends the two numeric edges of each row's bin.
It supports histograms and two-dimensional bins composed with the existing
Aggregate and Rect grammar. Migrate the penguin marginal histograms and let the
shared positional scales infer their domains.

## Contract and ownership

- The Core transform owns bin assignment. It accepts a field, optional extent,
  exact step or automatic maximum bin count, and output field names. With no
  extent it scans the logical rows in each facet, including all its blocks. A
  literal extent gives separate pipelines a common grid.
- Base step selection on Vega's decimal binning algorithm. Credit and link the
  pinned upstream source in JavaScript, and ship the existing license page
  alongside the production bundles.
- Use the existing field readers, preserve facet and block metadata, reuse
  untouched columns, and preserve ordering for untouched fields. Keep the
  transform independent of view state, scale resolution and renderers.
- The range's final edge belongs to its final bin. Interior edges begin the next
  bin. Invalid numeric values and values outside the rounded bin grid receive
  null edges. An absent authored field uses Core's missing-field diagnostic. The
  maximum bin count guides step selection. Rounding the extent outward can add a
  bin. Check identical values, empty inputs and fractional steps.
- A separate extent producer and the one-shot analysis API are outside the
  visualization grammar change. Removing the feature would affect its operator
  registration, spec type, docs and examples.

## Implementation and verification

1. Add the operator, authored spec binding, reference docs and changeset. Verify
   inferred bins span logical rows across blocks, explicit bins align
   independent inputs, and fractional boundaries produce matching edges.
2. Use the existing histogram surround test to verify that both marginal layers
   share the intended edges, brush updates the selected counts, and the
   scatterplot and both margins keep shared inferred scales. The spec retains
   zero-based count scales and excludes zero from the beak scales.

Tentative commit subject is `feat(core): add a numeric bin transform`.

Both steps are complete. Focused tests cover multi-block and faceted input,
fractional boundaries, and brush updates in the histogram surround. The
shared-example suite also initializes the migrated spec with the penguin data.
The Core and App production builds ship the license page alongside their
bundles.

## Compact bin codes

Core columnar dataflow owns the representation. For a single block with a small
grid and enough rows to reuse its entries, Bin will store one byte code per
physical row and use separate numeric lookup tables for the two edges. Code zero
represents null edges. The existing field readers decode the exact numeric edges
for filters, scales, renderers, and row readouts. Keep the dense path for wider
grids and multiple blocks, and keep source-side string encoding as it is.

Aggregate's compact counter can reuse its one-column tally when the two
dictionaries share the same code array and the first key is unique per code.
Decode both edges after counting in logical row order. Keep the existing paths
for separate code arrays, aliases in the first key, and validity bitmaps. The
shared counter is independent of Bin. Removing the optimization would restore
Bin's dense writer and remove the shared-code branch without affecting the
grammar, marks, or scale resolution.

Verify numeric edge and null readout, selected and repeated rows, first-use
order, alias fallback, and wide-grid fallback. Run the existing penguin brush
and surround tests and initialize the public histogram. Compare the full bin,
filter, and aggregate pipeline on a large single block against the dense path.

Tentative commit subject is `perf(core): count binned rows using shared codes`.

The implementation normalizes signed zero for both storage paths. Core tests
cover direct quantitative scale inference from coded edges as well as counting.
The independent review found a decoding cost for validity filters and indexed
arithmetic. Validity filters now evaluate each dictionary entry once, and the
existing indexed-expression hint keeps either bin edge dense when needed. A
newly attached branch can still read a cached dictionary until Bin runs again.

After review, a local run over 516,000 repeated penguin records took 8.8 ms with
shared codes and 20.5 ms with dense edges for binning, filtering, and
aggregation together.

The trimming pass shares one block publication for dense and coded edges.

## Reactive grid options

Accept `ExprRef` for `extent`, `step`, and `maxbins`. Follow `displace1d` and
use `bindScalar` with the existing columnar operator compiler. The graph
supplies the latest upstream table on each run and reuses it on parameter-only
changes. Keep field names static, validate resolved grid options, and reuse the
fixed grid for literal options. The binding and validation changes are local to
Bin and can be removed without changing shared expression machinery.

A headless spec verifies that a scale-domain expression and numeric parameter
updates change bin edges over the same source publication. The test fetches once
and uses no `collect`. Inferred grids and the existing histogram examples pass
their focused checks.
