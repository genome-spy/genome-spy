---
"@genome-spy/core": patch
---

<!-- category: fix -->

Make `regexExtract` write `undefined` to every output field when
`skipInvalidInput` skips a non-string value, even if a field already exists.
