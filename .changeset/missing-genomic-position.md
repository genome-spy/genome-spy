---
"@genome-spy/core": patch
---

<!-- category: fix -->

Prevent missing genomic positions from being mistaken for chromosome starts.

GenomeSpy now reports an error for missing, empty or non-finite positions in
`chrom`/`pos` encodings and `linearizeGenomicCoordinate`. Filter incomplete
records before linearization. Coordinate lookups skip missing positions when
selecting rows in a window.
