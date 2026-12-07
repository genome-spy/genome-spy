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
and ordinary reorderings should share storage. Physical gathers may use a shared
row mapping where that fits the existing operator. Keep dense-array fast paths
restricted to storage that supports direct indexing. Audit RegexFold and
MergeFacets, which currently bind some columns by direct index. Also check
expressions, domain reads, and collector/picking readback. A bulk string sort is
the first consumer that needs explicit materialization or a sort-local cache.
Preserve comparator semantics and avoid decoding repeatedly during comparisons.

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
   with direct and dictionary strings, nulls, numeric row ordering, projection,
   and a collector read. Cover the plain Arrow path across batches.
2. Handle bulk string reads in Collect and audit the existing direct-index
   adapters. Verify string sort ordering, selected or repeated rows, and
   representative composed Arrow readback. Run the focused Core suites,
   typecheck, and dataflow boundary check.
3. Compare the yearbook built from the same base and candidate in desktop Chrome
   with the same local dataset, cache policy, viewport, and WebGPU renderer.
   Record first-frame submission and embed time across multiple runs, verify the
   picked cell IDs against baseline, and check Arrow decode samples and browser
   memory. Capture transient high-water memory if the browser exposes a
   comparable metric. Keep the measurements with the plan for review.

Tentative implementation commit `perf(core): defer Arrow string decoding`.
