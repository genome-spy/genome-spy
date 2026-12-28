---
"@genome-spy/core": patch
---

<!-- category: fix -->

Arrow and Parquet ignore `format.parse` and use the field types stored in the
file. Remove the option from existing specifications. To convert values after
loading, use a `formula` transform.
