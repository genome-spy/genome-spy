---
"@genome-spy/core": patch
---

<!-- category: fix -->

Read missing (`.` or empty) custom BigBed text fields as `null` consistently in
both BigBed parsers instead of keeping the placeholder or omitting the field.
