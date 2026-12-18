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

## Results

Both milestones are complete. Review exposed two places where a second operation
could undo the benefits of the shared selection. Check dictionary compatibility
only at copied codes, and follow packed children directly through indexed
records. Flatten preserves absent parents and sparse children.

On the local seven-batch UMAP input, the median time for two numeric sorts of
815,777 rows fell from 938 ms to 100 ms over five warmed runs. Retained heap
plus ArrayBuffers fell from 319 to 107 MiB. A subsequent group by cell type took
2.9 ms versus 2.3 ms. CPU sampling guided the consolidation of dictionary
gathers and the change to check compatibility when registering a new block.

The tiled BAM replay matched five layers across three windows. Sorting 60,243
deletions with packed qualities emitted one block and read no sequences. Keep
single-window publication in BAM. It remained faster in the headless replay.
Eager Arrow consolidation and tile caching remain out of scope.
