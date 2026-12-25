---
"@genome-spy/core": minor
---

<!-- category: feature -->

GenomeSpy can skip unused underscore-prefixed fields in worker replies.

**Breaking change in 1.x.** Public records now omit top-level fields starting
with `_` unless directly encoded or explicitly retained. If clicks, picks,
selections, search, custom tooltips or view data APIs depend on `_batch`, add
`"retain": { "field": "_batch" }` to the unit view's encoding. Use
`"retain": "*"` to keep all transformed fields. The internal picking ID is
available on mark hits as `hit.uniqueId` and is excluded from public records.

GenomeSpy validates retained paths, including on empty datasets with known
fields. Explicit tooltip rows remain visible when they repeat a genomic
coordinate.
