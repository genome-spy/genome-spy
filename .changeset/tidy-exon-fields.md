---
"@genome-spy/core": patch
---

<!-- category: improvement -->

`flattenDelimited` and `flattenCompressedExons` skip copying unused parent
columns when downstream transforms request only a subset of fields.
