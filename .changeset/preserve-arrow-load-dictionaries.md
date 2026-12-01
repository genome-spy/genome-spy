---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Preserve Arrow string dictionaries when loading in-memory IPC files and streams
with `datasets.load()`. Callers can reuse the input buffer after loading.
