---
"@genome-spy/core": minor
---

<!-- category: feature -->

Reuse a horizontal annotation track beside a matrix by setting `transpose: true`
alongside `import`.

The track follows the matrix's y scale and keeps its own scale for lanes or
counts. Quantitative signals grow outward by default on both sides of a
surround. Expressions, transforms and interactions inside the track keep their
original horizontal coordinates.
