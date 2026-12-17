---
"@genome-spy/core": patch
---

<!-- category: fix -->

Keep distinct facet labels separate when they include null, undefined,
non-finite numbers, or dates. Rows with equal dates now stay together.
