---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Reduce memory use and loading time for wide TSV, CSV and Parquet files when
`regexFold` is followed by a `project` that selects the fields to keep.
GenomeSpy still downloads the full files.
