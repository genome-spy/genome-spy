---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Skip reading unused fields when a Parquet, BAM, or indexed VCF source's
declaring view starts with a `project`.

Parquet can also fetch fewer bytes when the server supports HTTP range reads.
