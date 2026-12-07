# Defer Arrow string decoding

## Goal

Remove eager cell ID decoding from the first render of the full-section yearbook
while preserving the string values exposed by Core. The 3.94 million cell IDs
are tooltip fields. A browser prototype that retained the Arrow backing
completed the first frame with zero ID reads and returned the expected IDs
through the picking readout after sorting. In the initial comparison, median
first-frame submission moved from 3.64 s to 2.70 s.

## Architecture

Publish a Core-owned lazy string column via Arrow's existing `readColumns()`
capability. The adapter supplies a physical-row reader and a bulk materializer.
Flechette already supports both access patterns through `Column.at()` and
`Column.toArray()`. The
[Arrow variable-width layout](https://arrow.apache.org/docs/format/Columnar.html#variable-size-binary-layout)
keeps offsets, values, and validity separately, so a value can be read from the
loaded IPC buffer without decoding adjacent strings. Use the existing Core block
selections to share column storage across logical row orders.

A single shared storage owner for each column holds either decoder callbacks or
a decoded array. After a successful full materialization, replace the callbacks
with the array. Bound field readers resolve through that owner so they do not
pin the old callbacks. The same IPC buffer can remain live through other Arrow
columns. The owner belongs to the published column, so source replacement and
view disposal follow the existing publication lifetime.

Use the representation for top-level UTF-8, LargeUtf8, and Utf8View on the Arrow
column path. Dictionary codes and labels keep their current path. Flat Arrow
tables without dictionaries keep their current block boundaries. The Arrow
registration continues to import Flechette through its dynamic decoder entry.
Existing URL and in-memory Arrow callers use the same publication contract.

Bind logical string values through the existing field and row helpers. Treat a
null as a present cell and keep logical selection and repeated rows. Projection
and ordinary reorderings should share storage. A same-column gather may use a
shared row mapping, including the existing present-null padding used by gathers.
Keep eager gathers where an existing multi-block operator coalesces interleaved
runs into new storage. In particular, `selectOrderedRows` can coalesce
interleaved dictionary-backed IPC batches and copy other selected fields.
Include an ordered multi-batch readback case to protect that boundary.

Expose an already-decoded dense backing to array-based consumers, including the
expression compiler, when it directly describes the column's physical rows. This
inspection must leave an unread backing lazy. Audit RegexFold and MergeFacets,
which currently bind some columns by direct index.

For a bulk string sort, decode the physical string column once when the sort
covers the whole backing. For a partial selection, cache values only when the
comparator reads them. Consider sorting paths with nested and secondary keys
separately from decoding the root string, since pre-evaluating a comparison
could read a property the comparator never visits. Use `numeric: false` for the
single-field string-sort benchmark.

## Scope and compatibility

The change targets the current Arrow URL and in-memory column readers. Parquet,
field projection into source reads, and packed BAM operations are separate
changes. There are no grammar or public embed API additions.

A potential cost is pinning the encoded backing for the lifetime of a rarely
read column or losing direct array access for workloads that repeatedly inspect
strings. Measure a string-heavy sort alongside the numeric yearbook path.
Preserve existing error and null behavior at field boundaries. Keep the
dependency one-way from the format adapter to the internal Core column type.
Removing the feature should amount to restoring eager Arrow publication and
removing the type and its branches from the shared column helpers and affected
operators.

## Implementation and verification

1. Add lazy backing and Arrow publication. Exercise a mixed Arrow IPC fixture
   with direct and dictionary strings, nulls, numeric row ordering, aliased
   projection, and picking readback. Cover the plain Arrow path across batches
   and the mixed IPC coalescing path, including nullable strings in output
   order.
2. Handle bulk string reads in Collect and audit the existing direct-index
   adapters. Verify string sort ordering, repeated rows, gather padding, and a
   reader bound before the backing switch. Check dense access after the switch
   and the expression fallback while a column is lazy. Run the focused Core
   suites, typecheck, and dataflow boundary check.
3. Compare the yearbook built from the same base and candidate in desktop Chrome
   with the same local dataset, cache policy, viewport, and WebGPU renderer.
   Record first-frame submission and embed time across multiple runs, verify the
   picked cell IDs against baseline, and check Arrow decode samples and browser
   memory. Capture transient high-water memory if the browser exposes a
   comparable metric. Keep the measurements with the plan for review.

Tentative implementation commit `perf(core): defer Arrow string decoding`.

## Results

Compared the default App development server on `origin/master` at `6570c8c9e`
with the implementation. Used desktop Chrome 158, WebGPU, a 1600 × 900 viewport
at 2× device scale, the same private yearbook asset, and disabled HTTP caching.
Five paired runs alternated order. The frame milestone is the end of Core's
first WebGPU frame submission on the CPU.

| Median across five runs              | Baseline  | Lazy strings |
| ------------------------------------ | --------- | ------------ |
| Navigation to embed resolution       | 2.87 s    | 1.65 s       |
| Navigation to first frame submission | 3.54 s    | 2.33 s       |
| JS heap at embed resolution          | 542 MiB   | 379 MiB      |
| JS heap at first frame submission    | 1,040 MiB | 628 MiB      |

First-frame submission improved by 1.21 s (34%). Heap numbers are point-in-time
Chrome measurements and are sensitive to GC timing. Both variants consumed the
same 104 MiB gzip payload and published 3,936,337 cells. The candidate rendered
the complete yearbook and returned the same IDs as the baseline for three
reordered rows via both the collector and picking readout.

In a separate CPU sampling pair, stacks under `readArrowColumns` accounted for
1,157 ms before and 3 ms after. A separate diagnostic load counted zero `cellId`
decodes through the first frame and six single-row decodes across the subsequent
collector and picking checks.

For a 100,000-row lexicographic sort of plain UTF-8 Arrow keys, median in-memory
load plus sort was 35.1 ms before and 34.6 ms after over 11 alternating measured
pairs in Node. Sort selections matched in every run.

## Implementation review follow-up

Share cell-reader binding between field access, RegexFold, and MergeFacets.
Parameter-selected expressions now use the field readers when the selected
fields are known and present. An ungrouped sort can decode the primary flat
string key in bulk when its selection has a full block's worth of rows. Sparse
and secondary keys are decoded as the comparator reads them.

A fresh five-pair Chrome run used the same baseline (`6570c8c9e`), data,
viewport and cache policy. Median first-frame submission was 3.40 s with eager
strings and 2.09 s with the follow-up. Median embed resolution was 2.71 s and
1.46 s, respectively. The diagnostic load again counted zero `cellId` decodes
before the frame and returned matching sampled picking IDs.

In 11 alternating Node pairs for a 100,000-string Arrow payload, the eager
baseline and follow-up took 7.1 ms and 0.6 ms for a 1,000-row selection. For a
full permutation, they took 43.6 ms and 51.5 ms when the two sizes were
interleaved. A run warmed with the full permutation first took 41.8 ms and 41.7
ms. Sorted selections matched for both sizes.
