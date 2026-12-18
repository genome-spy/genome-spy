---
"@genome-spy/core": patch
---

<!-- category: fix -->

Include overlapping structural variants in indexed VCF queries when `SVLEN`
defines their span on the reference.

This applies to symbolic deletions, duplications, inversions, and copy number
variants.
