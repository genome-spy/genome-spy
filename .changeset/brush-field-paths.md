---
"@genome-spy/core": patch
---

<!-- category: fix -->

Respect nested field paths in positional interval filters. Escape a literal dot
in a JSON field name as in `"region\\.start"`.
