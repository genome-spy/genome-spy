---
"@genome-spy/core": minor
---

<!-- category: feature -->

Add width-driven aspect ratios for standalone and concatenated plots.

Set `width: "container"` and `aspectRatio: 1` to keep a plotting area square as
the container resizes. Concatenations reserve the resulting height so charts
below the plot move with it. A vertical viewport can clip the plot without
changing its aspect ratio. An auto-height embed stays stable when a
width-consuming page scrollbar would otherwise repeatedly appear and disappear.
