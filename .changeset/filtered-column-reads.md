---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Reduce memory use when sorting interleaved rows from the same source block and
speed up label placement and selection by score.

Expressions run faster when reading whole records, nested fields from `project`,
filtered results from `bin`, `formula`, `lookup`, or `window`, and fields copied
into BAM alignment overlays. The `next_value` window operation also runs faster
on sparse data.
