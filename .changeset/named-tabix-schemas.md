---
"@genome-spy/core": patch
---

<!-- category: fix -->

Validate retained fields on empty Arrow and Parquet datasets loaded through the
embed API and on empty Tabix TSV windows. Named datasets initialized with `[]`
still accept data later.
