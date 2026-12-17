---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up loading dense BAM and Tabix tracks by decompressing large chunks in
parallel when the browser supports web workers.
