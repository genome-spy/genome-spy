# Margin layout implementation

## Title blocks

Kept the existing combined guide and title sizing. The grid passes available
edges into placement and reserves local group decorations. The actual text
block contributes to layout footprints. A short row drops its subtitle while
retaining its explicit height. Truncation affects only generated text rows.

The two title previews rendered in WebGL. SVG checks cover nested left and
right titles, top and bottom alignment, facet placement, expression updates
and truncation after resizing. Legacy layout snapshots passed unchanged.
