---
"@genome-spy/core": minor
---

<!-- category: fix -->

Reject invalid per-contig positions when linearizing genomic coordinates.

After applying the offset, positions must be whole numbers between zero and the
contig length. To migrate, correct the input coordinates or their offset. For
positions that intentionally extend beyond a contig, compute a linear coordinate
separately and encode it with a locus field.
