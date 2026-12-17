---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix lost rows and incorrect results in faceting, window aggregates, and label
layout.

Facets keep distinct labels such as `null`, `undefined`, and non-finite numbers
separate and group equal dates together. Window aggregates now handle frames
that start after the current row. When an input block repeats, `stack` and
`displace2d` assign each occurrence its own coordinates.
