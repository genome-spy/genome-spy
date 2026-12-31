# Backgrounds for view titles

GenomeSpy’s built-in [`overlay-title` style](../../packages/core/src/config/defaults/titleDefaults.js)
places a heading inside the plot without reserving space. As the user pans
or zooms, points or lines can move behind the heading and make it hard to
read. Let authors add a background to the existing style while keeping the
plot the same size.

A single background surrounds the title and subtitle. By default it fits
the text. Authors can also extend it across the frame to make a heading
band. Both options work with overlays and with titles that reserve space.
Existing titles keep their appearance unless an author opts in.

## Authoring

For example, a scatterplot could use this `title` property to keep
its heading legible over dense points. The built-in style supplies the
placement.

```json
{
  "title": {
    "style": "overlay-title",
    "text": "Daily rainfall",
    "subtitle": "Helsinki, 2025",
    "background": { "fill": "white", "fillOpacity": 0.9, "padding": 4 }
  }
}
```

A theme can set the same `background` in `config.style["overlay-title"]`
for all views using that style. An individual title can clear it with
`background: null`.

### Track theme examples

An IGV.js-style label adds a thin border to the overlay.
Canopy, a theme study on the separate Tracks branch,
uses a full-width band above the plot. Measuring the band with the title
would replace Canopy’s displaced shadow and manual spacing, even on rows
shorter than their heading.

These are proposed entries in separate themes' `config.style` dictionaries.
Apply each after `tracksTheme` on that branch. Both
examples route hub headings directly through the same style. Otherwise
`hub-side-title` forces a margin frame and a 200 px limit, which conflicts
with an overlay. Keep the compact label and honor explicit text overrides.

```js
// IGV.js
const style = {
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
    },
    "hub-track-title": {
        style: "track-title",
        text: { expr: "trackInfo.compactTitle" },
    },
};
```

```js
// Canopy
const style = {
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
    },
    "hub-track-title": {
        style: "track-title",
        text: { expr: "trackInfo.compactTitle" },
    },
};
```

### Title properties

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
  subtitle. Defer the exact IGV.js 50% cap. A pixel cap and the available
  width suffice for the first version.
- Distinguish missing content from a lack of room. When both strings
  resolve to empty, reserve nothing. When arrangement hides lines, keep
  the measured reservation stable so aligned plots stay put. If no visible
  text remains, skip the rectangle and text without another layout pass.
  [Line fitting](../../packages/core/src/fonts/truncateText.js) can leave
  only newline characters when even the ellipsis cannot fit.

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
rotation after resolving defaults. Side titles need explicit `angle: 0`
unless their style already sets it.

[Facet dimension titles](../../packages/core/src/view/facetView.js) use
TitleView and follow the same rotation rule. Clear inherited backgrounds
with `background: null` for rotated row titles. Keep the existing facet
restriction on margin frames. [Batched category labels](../../packages/core/src/view/facetHeaderView.js)
share title resolution but have no background property. Exclude inherited
backgrounds there before validating rotation or measuring overhang.

Leave axes, view backgrounds, Tracks generators and renderer APIs unchanged.
Removing this feature should touch only title contracts, layout, examples
and tests. No migration for existing specs.

## Delivery and acceptance

One implementation milestone, `feat(core): add fitted and full backgrounds to view titles`.
Update the schema, [title guide](../../docs/grammar/title.md), runnable examples
and Core changeset together. Verify the following before delivery.

1. Render the scatterplot in headless Core with the built-in overlay alone,
   a themed background and a local reset. Verify identical plot bounds in
   all three cases and identical text placement before and after the reset.
2. Exercise both track themes from JSON in headless Core. Check inherited paint,
   local overrides and clearing. Compare direct file and hub titles from
   local fixtures, including an explicit empty override. Verify SVG bounds
   and stacking for a long subtitle, multiline heading, subtitle alone and
   both strings empty. Shrink below the ellipsis width and expand again.
   Check that the entire block disappears and returns without a stale box.
3. In a stack with a shared x axis and unequal y axes, compare short and tall
   rows. The Canopy bands align and clear the marks without a shadow or fixed
   heading allowance. IGV.js overlays leave plot dimensions unchanged.
4. Resize a narrow browser embed and change labels, padding, stroke width
   and opacity through parameters. Compare WebGL, Canvas2D, SVG and PNG
   for matching text, corners and border placement. Pan through the overlay
   and check that marks remain pickable. Remove and reinsert a titled view.
5. Check a facet grid inheriting a title background. Verify a decorated
   column title, a rotated row title with the decoration cleared and
   unchanged category labels.
   Run focused layout and export tests, Core type and schema checks and
   the affected documentation examples.

## Implementation results

[TitleView](../../packages/core/src/view/titleView.js) now fits margin and
decorated titles together. It positions the padded block first, then extends
only the rectangle for a full band. Undecorated overlays retain their original
text marks. Centering text within each measured line fixed uneven padding
seen with an alphabetic baseline in the first WebGL capture.

The [runnable example](../../examples/docs/grammar/title/backgrounds.json)
shows both placements with a shared x axis. Focused SVG tests cover reactive
geometry, truncation, inherited styles, facet labels and title removal.
Temporary checks used local signal records and both styles above with direct,
hub and cleared labels. Chromium checks exercised WebGL and Canvas2D,
including live padding, border and opacity changes, PNG and SVG export and
picking beneath the overlay after resizing, zooming and panning.

Review uncovered two layout problems. Translating a margin heading could
hide its subtitle because the translation reduced the available height.
Fitting now accounts for movement along the edge and preserves the reserved
thickness. Aligned layouts now use the fitted rectangle directly and skip
titles that disappear on resize. The SVG regressions exercise both cases.

The existing Canopy theme still uses its shadow. Migrating the theme and
adding a new IGV.js study are separate Tracks work.
