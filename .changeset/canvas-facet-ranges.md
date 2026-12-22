---
"@genome-spy/core": patch
---

<!-- category: improvement -->

Speed up Canvas drawing and picking when zooming or panning through large
datasets.

Canvas reads fields directly from columns for common marks with simple encodings
and limits row preparation to candidate ranges for indexed data.
