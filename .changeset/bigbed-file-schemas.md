---
"@genome-spy/core": patch
---

<!-- category: fix -->

Keep BigBed file schemas separate so `regexFold` uses each file’s own fields
when a window combines several files.
