---
"@genome-spy/core": minor
---

<!-- category: feature -->

Add a `bin` transform for histograms and other binned plots.

The transform adds the lower and upper bin edges to each row. It can infer the
extent and choose a rounded width, or use explicit settings to align bins across
views. Expressions can adjust the extent, width, or target bin count as
parameters change.
