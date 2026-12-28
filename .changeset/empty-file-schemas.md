---
"@genome-spy/core": patch
---

<!-- category: fix -->

Check `encoding.retain` against field names in empty Arrow and Parquet files and
header-only CSV, TSV and DSV files. Inputs without a schema still defer
validation.
