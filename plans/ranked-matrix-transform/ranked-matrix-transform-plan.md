# Ranked matrix layout in Core

Display an existing symmetric matrix alongside irregularly spaced observations.
Using raw distances for cell widths makes clusters hard to read. Instead,
interpolate the visible x bounds to fractional ranks and narrow edge cells
as observations leave the viewport. Keep statistics and loading separate.

## One milestone

Implement `feat(core): lay out symmetric matrices on a continuous axis`.
The view binding supplies the x domain to the columnar operator. It emits
standard raster tiles and reuses unchanged slices from the last projection.
Document the input order and show a precomputed sensor matrix. No migration
or renderer changes are required.

Verify duplicate positions, edge continuity, empty windows, malformed input
and zoom after a value change. Check the example as a triangle in a browser.
Integer rounding can affect very narrow windows. Review whether requiring
integer coordinates and fixed window field names fits other use cases.
