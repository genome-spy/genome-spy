# Ordered blocks

## Ownership and scope

Core already allows many physical blocks per file. Keep source publication,
cache lifetimes, and public APIs unchanged. Collect, Stack, sampling and facet
merging choose order. Let columnar/blockRows.js publish it and let fields.js and
nestedColumns.js handle storage. Readouts, picking and renderers continue to see
logical values. See [#803](https://github.com/genome-spy/genome-spy/issues/803)
and [#873](https://github.com/genome-spy/genome-spy/pull/873).

Extend the selection-vector approach described in the columnar README. Keep the
existing selection for shared storage. For compatible rows interleaved within a
file, use source and physical row indices shared across indirect columns. Gather
plain arrays, typed columns and compatible dictionary codes directly. Keep
expensive lazy and nested values deferred. Preserve file, root and incompatible
schema boundaries. Avoid full copies of read sequences, tiny blocks per
alternating row and special policies in each operator.

## Milestones

1. `perf(core): share row selection across ordered blocks`. Replace the
   dictionary-specific gather and merge writer. Check sparse presence, nulls,
   repeated rows, grouped and sorted output, picking and backing ownership.
   Document the internal contract. No grammar migration, new cache or eager
   Arrow reader change.
2. `refactor(core): simplify ordered block publication`. Measure line counts and
   profile the mixed and single-storage paths. Compare the paired UMAP sorts,
   downstream scans and headless pileup. Trim redundant code and check
   regressions in the touched paths.

Risks include indirect chains on repeated reordering, loss of typed fast paths
and memory retained by small selections. Keep the new representation local to
column helpers. Verify that selectors compose, file boundaries still survive,
and numeric sorting leaves unrelated strings untouched. Test different source
layouts and monitor allocation costs before widening scope.
