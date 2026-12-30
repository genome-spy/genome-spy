---
"@genome-spy/core": minor
---

<!-- category: feature -->

JSON specifications can import views by calling a generator registered with
`embed()` or `createHeadless()`.

Each generator builds a view from its arguments when the import is created.
Named instances can then be controlled independently through parameters.
