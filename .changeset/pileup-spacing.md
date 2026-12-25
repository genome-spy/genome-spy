---
"@genome-spy/core": patch
---

<!-- category: fix -->

Allow `pileup` to reuse preferred and fallback lanes when the gap exactly
matches `spacing`. With zero spacing, adjacent intervals can share a lane.
