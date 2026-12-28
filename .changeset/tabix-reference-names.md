---
"@genome-spy/core": patch
---

<!-- category: fix -->

Preserve chromosome names such as `01` in Tabix TSV records, including when
`addChrPrefix` is used for lookup.
