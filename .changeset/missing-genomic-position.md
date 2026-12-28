---
"@genome-spy/core": patch
---

<!-- category: fix -->

Prevent missing genomic positions from being mistaken for chromosome starts.

Both `chrom`/`pos` encodings and `linearizeGenomicCoordinate` skip rows with
missing, empty or non-finite positions. To count all records, compute the count
before explicit linearization. Coordinate lookups also skip missing positions
when selecting rows in a window.
