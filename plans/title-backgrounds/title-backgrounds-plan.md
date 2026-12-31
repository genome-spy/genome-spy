# Backgrounds for view titles

A title and its subtitle form one block. Give that block a fitted background
for an IGV.js-style label or a band across the title frame for a Canopy-style
heading. Keep placement and space reservation independent of the paint.

IGV.js positions an HTML label over the plot and draws it again for SVG.
Use its appearance as a reference. GenomeSpy can draw the same measured
rectangle in interactive views and exports. [Canopy](../tracks/theme-studies.md#1-measure-the-title-and-its-background-together)
currently borrows the plot shadow and leaves space by hand. A reserved band
should fit even when the plot is shorter than its heading.

## Authoring

These are proposed entries in separate themes' `config.style` dictionaries.
The existing track generator supplies the text.

```js
// IGV.js
"track-title": {
    style: "overlay-title",
    dx: 8,
    offset: -8,
    background: {
        fill: "white",
        stroke: "#444",
        strokeWidth: 1,
        cornerRadius: 2,
        padding: { left: 4, right: 4 },
    },
}
```

```js
// Canopy
"track-title": {
    style: "group-title",
    frame: "margin",
    orient: "top",
    anchor: "start",
    align: "left",
    offset: 0,
    fontSize: 14,
    fontWeight: "bold",
    subtitlePadding: 2,
    background: {
        extent: "full",
        fill: "#dceae0",
        padding: { left: 12, right: 12, top: 6, bottom: 6 },
    },
}
```

Add `background?: TitleBackground | null` to [Title](../../packages/core/src/spec/title.d.ts).
Omission inherits the theme. Explicit `null` clears the decoration through
[normal title precedence](../../packages/core/src/config/styleUtils.js).
Reuse rectangle fill, stroke, their opacities, stroke width and corner
radius types from [mark.d.ts](../../packages/core/src/spec/mark.d.ts),
including expression support. Default to no fill or border, a 1 px border
when stroke is specified, square corners and zero padding. Use Core's
`PaddingConfig` (number or named sides) or a numeric expression for padding.
Keep `extent` static. Leave shadows and separate subtitle styling beyond
existing typography out of scope.

## Geometry

- `"content"` (default) encloses the visible heading and subtitle. Take
  their maximum width and summed heights, including multiline text. Count
  `subtitlePadding` only between two visible blocks. Inset text by padding
  plus the border width on each edge. Keep the stroke inside the outer box.
- `"full"` extends that same box along the selected frame edge. Capture
  the frame before shrinking to the text. A top margin spans the plot width.
  A top bounds title includes the guides. A side band spans the frame height.
  Anchor and align text within the padded area.
- Place the outer box using the title's anchor, offset and translations.
  Preserve the 8 px top and left insets in the overlay example. A reserved
  title contributes its decorated thickness and gap to layout. An overlay
  contributes zero. Keep existing axis placement and title z-order.
- Fit each line to the available inner width before measuring the box.
  Keep the existing pixel `limit` as a text cap. Reuse margin ellipsis and
  heading priority when space is tight. A missing heading still permits a
  subtitle. When neither survives, draw nothing. Empty strings reserve no
  space. Exact percentage limits like IGV.js's 50% are deferred to avoid
  introducing a second sizing grammar or width-dependent side margins.

## Implementation and boundaries

Keep the feature in [TitleView](../../packages/core/src/view/titleView.js).
Share its fitted text measurement between overhang calculation and
arrangement. Use [existing title coordinates](../../packages/core/src/view/gridView/gridChild.js)
and keep the text and rectangle in the same coordinate system during scroll.
Arrange one noninteractive rectangle before the text children, independent
of their heading and subtitle indexes. Use the existing mark pipeline for
paint, export and disposal. A DOM overlay would duplicate that work.
The view border helper uses four rules and cannot give us rounded corners.

Bind nested layout expressions in the title's parameter scope with existing
reflow and disposal hooks. Text, typography, padding and stroke width can
change geometry. Pass paint expressions directly to the mark. Toggling
opacity must not move the plot. Preserve the existing path for undecorated
titles, including rotation. Reject decorated titles with nonzero or dynamic
rotation. Check [batched facet headers](../../packages/core/src/view/facetHeaderView.js)
separately because they share title resolution but bypass TitleView.
Do not allocate space for a decoration they cannot draw.

Leave axes, view backgrounds, Tracks generators and renderer APIs unchanged.
Removing this feature should touch only title contracts, layout, examples
and tests. No migration for existing specs.

## Delivery and acceptance

One implementation milestone, `feat(core): add fitted and full backgrounds to view titles`.
Update the schema, [title guide](../../docs/grammar/title.md), runnable examples
and Core changeset together. Verify the following before delivery.

1. Exercise both examples from JSON in headless Core. Check inherited paint,
   local overrides and clearing. Verify SVG bounds and stacking for a long
   subtitle, multiline heading, subtitle alone and both strings empty.
2. In a stack with a shared x axis and unequal y axes, compare short and tall
   rows. The Canopy bands align and clear the marks without a shadow or fixed
   heading allowance. IGV.js overlays leave plot dimensions unchanged.
3. Resize a narrow browser embed and change labels, padding, stroke width
   and opacity through parameters. Compare WebGL, Canvas2D, SVG and PNG
   for matching text, corners and border placement. Pan through the overlay
   and check that marks remain pickable. Remove and reinsert a titled view.
4. Check an ordinary chart outside Tracks and an undecorated facet grid.
   Run focused layout and export tests, Core type and schema checks and
   the affected documentation examples.

The main open question is how much of the existing fitted text path can
serve both overlays and margins while preserving ordinary title positions.
Resolve it against the two examples before extracting any shared helper.
