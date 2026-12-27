---
"@genome-spy/core": patch
---

<!-- category: fix -->

Fix `window` and `joinaggregate` restarting calculations at file boundaries.

Within each facet, calculations now span all files, even when sorting
interleaves their rows. To calculate results separately for each file, add a
file identifier to the data and include it in `groupby`.
