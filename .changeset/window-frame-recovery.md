---
"@genome-spy/core": patch
---

<!-- category: fix -->

Recover moving `window` aggregates when an infinite value or a string that
converts to `NaN` leaves the frame.
