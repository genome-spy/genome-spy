---
"@genome-spy/core": patch
---

<!-- category: fix -->

Report invalid `encoding.retain` fields on empty tables with a known schema
after `regexExtract`, `window`, `joinaggregate`, `measureText`, `truncateText`,
`pileup` or `stack`.
