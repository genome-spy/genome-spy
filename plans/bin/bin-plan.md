# Bin transform

## Implemented

`bin` appends numeric edges to logical rows for use with Aggregate and Rect. It
uses an explicit extent or infers one per facet across its blocks. Interior
edges start a bin, and the final bin includes its upper edge. Invalid numeric
values and values outside the rounded grid receive null edges.

The penguin marginal histograms and surround acid test use `bin`. The margins
share inferred positional domains with the scatterplot and share edges across
the full and brushed distributions. The reference page includes a simple penguin
histogram. The source credits Vega.

For eligible single-block facets, both edges share a byte code buffer with a
numeric lookup table for each edge. Code zero represents null. Aggregate can
tally shared codes in first-use order when each code has a distinct first-key
value. Wider grids and multi-block facets use dense edge columns. Indexed
expressions can request dense edges. A newly attached branch can still read a
cached dictionary until Bin runs again.

`extent`, `step`, and `maxbins` accept expression references through the
existing scalar binding. The graph supplies the current upstream table again
when these dependencies change. A headless test exercises all three options,
including an independent scale domain, and verifies that the source is fetched
once.

The operator preserves row selections, file provenance, and ordering for
untouched fields. Aggregate's shared-code path accepts any eligible pair of
dictionary columns. Bin uses the existing expression and graph machinery for
replay, so removing Bin would primarily affect its binding, grammar, and
examples.

## Verification

The full Core suite passed, including faceted and multi-block input, fractional
boundaries, dictionary readout, compact-count fallback, and brush updates.
Workspace type checks, lint, dependency checks, and release checks passed. Both
Core and App production builds included the Vega license notice.

On an Apple M5, binning, filtering, and aggregating 5 million repeated penguin
rows took a median of 46.7 ms with shared codes and 179.1 ms with dense edges in
one block. Five blocks took 176.1 ms on the dense path. Edge storage fell from
80 MB to about 5 MB in the single-block case.

## Review and deferred work

- **Documented.** Reading a scale inferred from the bin edges can feed the
  histogram's output back into its extent and silently undercount. The reference
  page explains how to use an independent domain or omit the extent.
  [Bin documentation](../../docs/grammar/transform/bin.md)
- **Open.** Widening the extent can change decimal rounding at an interior edge
  while the step stays fixed. With `step = 0.123456789012345`, the value
  `3 * step` falls in different bins for `[0, 3]` and `[0, 30]`. Edge rounding
  should depend on the step and edge index.
- **Deferred.** Share Bin's edge dictionaries across a facet's blocks so
  Aggregate can tally selected codes in first-use order.
  [Aggregate TODO](../../packages/core/src/data/columnar/transforms/aggregate.js#L331)
- **Deferred.** Consider an internal transform that harmonizes independently
  encoded dictionaries across blocks.
  [Dictionary harmonization TODO](../../packages/core/src/data/columnar/blockRows.js#L174)

Retire this plan before merge once the open review item has been resolved or
explicitly deferred.
