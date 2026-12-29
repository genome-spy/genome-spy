# Aligned titles in nested vertical stacks

## Goal and scope

Give horizontal titles a common left edge while letting each row use the
available width up to its own axis or legend. Keep the plot aligned across
nested vertical stacks. Let horizontal separators reach the same outer edge even
in rows without titles. Both behaviors are opt-in.

The first consumer is a genome browser, but the layout belongs to Core and
should work for any stack of charts. The mockup illustrates a possibility. It
does not prescribe controls, backgrounds, legends or a new track type. Keep the
tracks package, hub metadata policy, browser UI, custom point shapes and
documentation examples out of this branch. No migration for existing specs.

## Layout contract

Today [GridChild](../../packages/core/src/view/gridView/gridChild.js) adds a
child's local guides, reserved title, view overhang and padding.
[GridView](../../packages/core/src/view/gridView/gridView.js) takes the largest
combined requirement in a column and restores each nested view's own overhang
around the common plot slot. This already saves space. Keep this calculation.

For example, with a 10 px title gap, a 112 px title without an axis and an 8 px
title beside a 60 px axis need 122 px together. Adding the two independent
maxima would reserve 182 px. With a plot starting at 122, both titles should
start at 0. Available text widths are 112 and 52. With a nested group that needs
only 78 px, its local origin is 44. Its internal separators should still be able
to start at 0. These measurements came from a headless layout probe. Use
geometry relationships in tests so font changes do not break them.

### Proposed grammar

- Extend [Title](../../packages/core/src/spec/title.d.ts) with an opt-in
  `frame: "margin"` for reserved, unrotated left titles. The frame is the
  available rectangle outside local guides. Align text within that rectangle.
  Inherit the plot's vertical span. With a left title, `anchor: "end"` selects
  the top edge. Use `align: "left"`, `baseline: "top"` and `angle: 0` for the
  illustrated layout. Keep `offset` as the minimum gap to the guides. Validate
  unsupported combinations explicitly, including non-reserving titles and
  negative offsets. Do not change the meaning of `group` or `bounds`, or infer
  new behavior from angle alone.
- Extend [SeparatorProps](../../packages/core/src/spec/view.d.ts) independently.
  Candidate spelling is `includePlotMargin: "aligned"`. Preserve the existing
  boolean defaults and semantics. For horizontal separators this extends the
  start to the inherited edge and keeps the existing right endpoint. Define this
  initially for vertical stacks. Vertical rules retain their local full span,
  including in a mixed grid.
- Use named title styles and each concat's own `separator` property. On this
  branch [GridView](../../packages/core/src/view/gridView/gridView.js) reads
  separators directly from specs. Integrate with concat theme defaults
  separately when the tracks branch has landed. No dependency on that branch.
- Keep facet category headers on their existing frames.
  [FacetHeader](../../packages/core/src/spec/channel.d.ts) currently picks
  `frame` from Title. Narrow that field explicitly if the union grows.
  [FacetView](../../packages/core/src/view/facetView.js) also arranges facet
  dimension titles directly. Reject the new frame there and on category headers
  after style resolution. A title on the whole facet placed by a parent grid can
  use the new frame. Test all three paths.
- For margin titles, place the subtitle below the heading. Allow explicit string
  arrays, `lineHeight`, `subtitleLineHeight` and a pixel `limit` for truncation.
  Existing scalar and expression text and legacy subtitle placement stay
  supported. Defer automatic wrapping and arbitrary child specs.

### Arrangement and ownership

1. Measure the natural width of each margin title block as the widest displayed
   line plus its gap. Reuse font metrics and the existing
   [truncation helper](../../packages/core/src/data/columnar/kernels/truncateText.js).
   A limit caps desired width, never forces a column width. Use explicit line
   breaks to avoid feedback between plot width and row height.
2. During arrangement use the outer usable left edge of the column, after root
   padding and shared outer decorations. Carry that coordinate through the
   existing
   [grid child placement](../../packages/core/src/view/gridView/gridChildArrangement.js)
   path per placement. Keep it independent of title presence. Derive it from
   allocated rectangles before arranging descendants. Avoid walking parents,
   storing global coordinates or depending on decoration draw order.
3. Pass unused space through a nested stack when the child exports the same
   horizontal plot interval and has an unobstructed left margin. Adding an
   untitled single-column wrapper must be neutral. Honor explicit padding. A
   reserved group title or outside group guide owns its strip. Start the
   descendants and their separators inside it. A top or overlay title does not
   consume left space. An inside axis consumes no external width. Start a local
   scope at independent columns, a suppressed left overhang, a clipping viewport
   or structural panels that interrupt the margin. Respect scroll clips, shared
   axes and legend reservations exactly once. Never extend through a neighboring
   panel or borrow space across a facet.
4. [GridChild.arrangeTitle](../../packages/core/src/view/gridView/gridChild.js)
   knows the viewport and local guide bounds. The title region ends at the local
   guide edge minus the gap. Start from the allocated column after GridView has
   deducted shared guides. Subtract only the local exterior guides in GridChild.
   Never deduct the shared axis again. Clamp available width to zero. Use the
   region directly in [TitleView](../../packages/core/src/view/titleView.js) for
   margin layout, avoiding a second application of legacy offsets. Keep the full
   region separate from its text content so future leading and trailing marks
   can consume insets. No icon properties or actions now.
5. Give [SeparatorView](../../packages/core/src/view/gridView/separatorView.js)
   the extended horizontal span for both coordinate normalization and
   arrangement. Keep the row gap midpoint, clipping policy, ordering and
   visibility logic intact. Leave plot rectangles, scales, backgrounds and
   scroll extents alone. In `GridView.getLayoutFootprints()`, record the actual
   margin block directly. The legacy `edgeBands` calculation adds overhang to
   the anchor frame and would count an allocated block twice. Check surround
   corner reuse and hit routing with this distinction. Preserve existing chrome
   identity, picking exclusions and disposal. Future interactive decorations
   would need input routing beyond the child's local bounds. The current text
   remains noninteractive.
6. Keep [View.getTitleText()](../../packages/core/src/view/view.js) a plain text
   API. Join title lines with a space for search, tooltips, SVG metadata and App
   view settings. Keep the untruncated text available to these consumers.
   Preserve scalar expression evaluation. Test single and empty arrays and check
   shared title helpers used by facet headers.

### Precedents and tradeoffs

[Vega grid headers](https://github.com/vega/vega/blob/v6.4.0/packages/vega-view-transforms/src/layout/grid.js)
coordinate header positions across rows.
[Vega-Lite facet headers](https://github.com/vega/vega-lite/blob/v6.4.3/src/compile/header/assemble.ts)
use that facility. Ordinary side titles in Vega still position the subtitle
beside the title. Borrow explicit multiline text and truncation semantics from
[Vega titles](https://vega.github.io/vega/docs/title.html). Use GenomeSpy's
existing placement model and text marks. No external code is needed.

An extra hconcat per row would make the generator own guide layout and
complicate shared axes and dynamic insertion. A fixed title column wastes space
in the unequal-width case. Keep the new logic confined to title and separator
consumers and their shared layout input. Removing these options should leave
ordinary grid sizing and backend code intact.

## Delivery and acceptance

1. **Aligned left titles.** Add the opt-in frame, measurement and placement
   support together with vertically stacked scalar subtitles and correct
   footprint reporting. Measure the wider line and the combined height,
   including subtitle padding. Test a subtitle wider than the heading. Update
   `examples/core/layout/margin-titles.json` from its current baseline to use
   the option. Verify the long-title/short-axis case, fixed and growing plot
   widths, flat versus nested stacks, local and shared axes, and a wrapper with
   padding. Check legacy side, rotated, bounds and overlay title snapshots.
   Update specification JSDoc, schema and the Core changeset. Tentative commit
   `feat(core): align side titles within the available plot margin`.
2. **Separators.** Reuse the placement edge independently of titles. Enable the
   option in `examples/core/layout/nested-separators.json`. Check two nesting
   levels, a titled group, a title-free group, hidden rows, and an adjacent
   column. Assert matching left endpoints and unchanged vertical positions in
   SVG. Check both legacy boolean settings. Update the option reference and
   changeset. Tentative commit
   `feat(core): extend nested separators to the aligned margin`.
3. **Multiline text.** Implement explicit lines, width limits, independent line
   heights and plain-text normalization. Reuse generated text units. Keep the
   existing layout for ordinary side titles, including rotated ones, when
   measuring the new text blocks. Extend the title example with a multiline
   subtitle and bounded long label. Exercise text updates, short rows and a
   constrained width. Verify text bounds, spacing, clipping and layout
   footprints. Update title types, schema and release notes. Tentative commit
   `feat(core): lay out multiline margin titles and subtitles`.

The two offline examples use the current grammar. Update their sibling
screenshots when enabling the options. In the
[nested example](../../examples/core/layout/nested-separators.json), headless
SVG at 640 px currently gives left endpoints of 0, 63 and 132 px, then 0 and 69
px with the overview hidden. Enabling aligned separators should give a common
start in both states. In the
[title example](../../examples/core/layout/margin-titles.json), align the title
starts without moving the plot or changing its width.

Keep both examples independent of the tracks branch. Defer docs examples to a
later decision. At integration, run the focused grid, title, layout and shared
example suites. Inspect SVG geometry and the two examples in WebGL at narrow and
wide sizes. Check Canvas2D and WebGPU with the same placements where available.
Compare `title_bounds.json`, `grid/complex_grid_layout_separators.json` and
`grid/scrollable_viewport.json`. Toggle visibility, resize, insert and remove
the widest row. Expect no stale positions, extra scale domains or changed legacy
placements.

## Open decisions and risks

- Decide whether to support other sides in the first public API. The motivating
  case only needs the left. Do not promise symmetry without geometry tests.
- Decide how to fit a block taller than its row. Prefer keeping explicit row
  heights and dropping trailing subtitle lines before growing compact tracks.
- Check dynamic expression measurement and late font availability. Measure
  resolved lines and invalidate through the existing layout lifecycle. Avoid
  subscriptions per datum and layout work during ordinary panning.
- Verify that extending a decoration beyond its local grid remains valid for
  clipping, layout footprints and export. Use a local boundary where a parent
  owns that space. Review this boundary before adding any future controls.
