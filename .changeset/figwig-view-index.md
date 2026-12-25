---
"@genome-spy/core": minor
---

<!-- category: feature -->

FigWig tracks can now use a view index to omit missing values from fast
summaries.

Set `indexUrl` to the matching `.fwi` file. Indexed summaries use rounded signal
sums and exact counts of valid bases. Existing specifications keep their current
behavior.
