---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Canvas renders raster marks with continuous color scales faster, especially when
many cells contain zero.

Canvas samples opaque gradients, so some cell colors may differ slightly from
the exact scale output.
