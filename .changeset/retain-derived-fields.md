---
"@genome-spy/core": patch
---

<!-- category: fix -->

Report invalid `encoding.retain` fields after `regexExtract`, `window` or
`joinaggregate` even when the input table is empty and its fields are known.
