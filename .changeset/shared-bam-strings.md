---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix worker replies running out of memory when `flattenCigar` or
`alignmentMismatches` retains long BAM `cigar` and `md` strings on expanded
rows.
