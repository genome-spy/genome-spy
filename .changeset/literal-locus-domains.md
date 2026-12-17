---
"@genome-spy/core": minor
---

<!-- category: feature -->

Paste genome-browser coordinates directly into a locus scale's `domain`.

Literal strings such as `"chr3:450,001-950,001"` use one-based inclusive
positions. For programmatic use, supply zero-based inclusive endpoint objects in
an array. Domain expressions must return arrays.
