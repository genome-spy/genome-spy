---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up grouping, filtering and case conversion for repeated labels with more
than 256 distinct values, such as sample IDs in large cohorts. Aggregations such
as sums and means can now reuse compact codes for the first grouping field.
