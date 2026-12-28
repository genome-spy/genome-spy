---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix row-based Parquet reads when hyparquet 1.34 or newer is installed.

Core now requires hyparquet 1.35, which decodes files with many columns faster
and reads large unsigned 32-bit delta-encoded values correctly.
