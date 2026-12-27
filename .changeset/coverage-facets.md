---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix `coverage` splitting overlapping intervals at file boundaries.

Spans whose weights cancel to zero are omitted, including at the end of a
chromosome. Sort the combined input by start within each facet. With `chrom`,
group rows by chromosome first and sort by start within each chromosome. Invalid
ordering now raises an error. For independent coverage tracks, facet by sample
before computing coverage.
