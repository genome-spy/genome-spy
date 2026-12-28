---
"@genome-spy/core": patch
---

<!-- category: fix -->

Check `encoding.retain` against the field names in header-only CSV, TSV and DSV
inputs and empty Arrow and Parquet files. Inputs without a schema still defer
validation.
