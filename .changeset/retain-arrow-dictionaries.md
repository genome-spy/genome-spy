---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Prepare large categorical datasets faster by retaining Arrow dictionaries and
encoding repeated labels in columns used by eligible scales and transforms.
Grouping by sample also benefits when the rows within each sample need genomic
ordering.

Filters using strict categorical comparisons and formulas using `upper` or
`lower` can evaluate each label once per data block.
