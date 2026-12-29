# Margin layout implementation

## Title blocks

Kept the existing combined guide and title sizing. The grid passes available
edges into placement and reserves local group decorations. The actual text
block contributes to layout footprints. A short row drops its subtitle while
retaining its explicit height. Truncation affects only generated text rows.

The two title previews rendered in WebGL. SVG checks cover nested left and
right titles, top and bottom alignment, facet placement, expression updates
and truncation after resizing. Legacy layout snapshots passed unchanged.

## Separators

Aligned separators extend only along the rule. SVG assertions cover both
orientations, visibility changes, adjacent panels, reserved group titles,
title-free groups and both boolean modes. The nested WebGL previews now show
common endpoints in the vertical and horizontal examples.
