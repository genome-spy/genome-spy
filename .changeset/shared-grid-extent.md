---
"@genome-spy/core": minor
---

<!-- category: feature -->

Shared axes can draw continuous grid lines across stacked plots and the gaps
between them.

Set `gridExtent: "container"` on the shared x axis of a vertical stack or the
shared y axis of a horizontal stack. The setting also spans chromosome grid
lines and alternating chromosome fills.

Per-view grids now use the styling for the side where their axis appears,
even when GenomeSpy chooses that side automatically.
