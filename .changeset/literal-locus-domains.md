---
"@genome-spy/core": minor
---

<!-- category: feature -->

Paste genome-browser coordinates directly into locus scale domains and zoom
bounds.

In `domain`, `domain.initial`, and `zoom.extent`, literal strings such as
`"chr3:450,001-950,001"` use one-based inclusive positions. For programmatic
use, supply zero-based inclusive endpoint objects in an array. Domain
expressions must return arrays.
