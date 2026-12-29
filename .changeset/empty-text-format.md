---
"@genome-spy/core": patch
---

<!-- category: fix -->

WebGL text marks now apply D3’s default numeric formatting when `format` is
an empty string, matching the other renderers. Omit `format` to preserve
literal text.
