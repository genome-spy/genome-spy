---
"@genome-spy/core": patch
---

<!-- category: fix -->

Make FigWig panning faster by reusing downsampled signal blocks across viewport
changes. FigWig loads visible data first, then prefetches adjacent blocks to
extend the range you can pan without waiting for another read.
