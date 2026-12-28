---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Load Arrow and Parquet files with URL labels such as patient IDs directly into
columns. This avoids creating a temporary object for every row.
