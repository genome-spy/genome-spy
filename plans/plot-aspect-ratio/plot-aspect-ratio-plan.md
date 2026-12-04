# Width-driven plot aspect ratios

## Goal and grammar

Make the RNA and ATAC plots in the paired UMAP specification equally wide and
square as their embed resizes. The layout remains a horizontal pair above a
full-width count chart with a 160 px plotting height. The page can grow past the
viewport vertically.

Each scatter plot declares `"width": "container", "aspectRatio": 1`.
`aspectRatio` is a finite positive number in width-to-height order. The plot
must declare `width` and omit `height`. Existing width sizing determines the
allocated width, including grow weights, fixed widths, and width bounds. The
ratio applies to the plotting rectangle. Each plot starts at the top of its row
and keeps its derived height when a sibling needs a taller row.

Support rectangular unit and overlaid plots in ordinary concatenations,
including the implicit wrapper around a standalone plot. Reject conflicting
height and viewport settings and placements that do not own an independently
arranged plot rectangle. A future design can cover height-driven sizing,
ratio-preserving fit within a fixed rectangle, and plots inside facets or
surrounds. Scale domain coupling is a separate contract.

The [CSS layout model](https://www.w3.org/TR/css-sizing-4/#ratio-dependent-axis)
derives an automatic dimension from the other dimension using a width-to-height
ratio.
[Bokeh's scale-width mode](https://docs.bokeh.org/en/latest/docs/reference/models/plots/Plot/#bokeh.models.Plot.sizing_mode)
uses that relationship for responsive components. Matplotlib's
[box aspect](https://matplotlib.org/stable/api/_as_gen/matplotlib.axes.Axes.set_box_aspect.html)
uses the inner plotting rectangle, which is the intended boundary here. These
are references for the contract.

## Layout ownership and compatibility

`View.getSize()` and `GridView` own sizing. The grid already separates plot
tracks from spacing, padding, and guide reservations, resolves columns and rows,
and recalculates allocations when guide measurements change. Use the full
unsnapped plot track width for both measurement and placement. Effective
device-pixel ratio depends partly on canvas height, so feeding pixel-snapped
widths into the canvas height can keep the live layout from settling. Measure
ratio-dependent child grids before final placement of their parent's rows, so a
change in a nested row moves following siblings during the same layout. Publish
the resized plot rectangle through the normal arrangement path for axes,
clipping, picking, and scale range updates.

Treat the derived height as fixed content for row and root canvas measurement.
Reuse the size cache invalidation for ancestors and the existing canvas-size
settling on resize. Keep measurement in Core so live backends and exports use
the same rectangles. Export keeps its existing output bounds, including the
documented default to the live canvas height when only width is overridden.
Check that the first layout works in an auto-height embed and that a larger or
smaller width recomputes the height, including fractional widths and DPR. The
authored width, guide measurements, and resolved track are the only inputs to
the ratio calculation. Existing specifications keep their sizing behavior.

The main risk is measuring a nested row with stale guide reservations or
allowing a provisional arrangement to set the positions of its siblings. A
second risk is treating the common row height as the actual height of every
plot. The layout tests cover unequal plot widths, a wrapping top legend, and
following fixed-height charts. The paired UMAP instance exercises its actual
guides and interactions at different sizes.

Vertically arranged side legend groups beside ratio plots and their enclosing
grids use their natural stack. Their width can then be determined before the
plot height, with room reserved for the stack even if the plot is short.

To remove the feature, remove the specification property and validation, the
ratio measurement and per-plot height selection in the grid, and the feature
tests and docs. Existing flex allocation, renderer inputs, scales, selection
state, and device-pixel handling stay with their existing owners.

## Implementation and verification

- [x] Review the grammar and measurement design independently. Review findings
      informed the full-width measurement, height-independent snapping, export
      bounds, and validation across the full layout path.
- [x] Implement the public type and runtime validation, width-driven sizing in
      layout, and shared geometry for final placement. Add a headless regression
      modeled on the paired UMAP layout and a neighboring layout with unequal
      widths, a layered plot, and a non-square ratio. Check sizing both on
      initial layout and after a width change. Document the grammar in the
      concat guide, regenerate the Core and App schemas, and add a Core minor
      changeset. Tentative commit:
      `feat(core): support width-driven plot aspect ratios`.
- [x] Update and exercise the local paired UMAP specification as the integration
      case. Confirm both data rectangles stay square, the count chart keeps its
      plotting height, and guides and brushing follow the resized geometry.
      Verify live WebGL resize and SVG export through their normal entry points.
- [x] Review the complete implementation independently, resolve findings, and
      rerun the affected checks. The review found first-layout feedback from
      side legend wrapping and a fixed sibling that could stretch when reserving
      legend space. The regression tests cover both cases.

## Verification

- The local pair stayed square across two browser widths. The counts plot
  retained its 160 px height, shift-drag set the RNA brush after resizing, and
  the SVG used the live canvas dimensions. Width-driven host resizes are queued
  before the next animation frame so a growing canvas can resize outside
  [resize observer delivery](https://www.w3.org/TR/resize-observer/#html-event-loop).
- The local spec validated with the generated Core and App schemas. The focused
  layout and live-canvas tests, TypeScript, lint, and release checks passed.
- The full Core suite has one existing failure in the categorical point
  projection schema test, reproduced on the branch's starting commit.
