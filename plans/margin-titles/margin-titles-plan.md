# Aligned margin titles and separators in nested grids

## Outcome

Both milestones are complete. See the [implementation journal](journal.md)
for review findings, checks and decisions. The proposal below records the
original design. A later request added a [live documentation example](../../examples/docs/grammar/title/margin-titles.json)
and an [anchor diagram](../../docs/img/title-anchors.svg).

## Goal and scope

Align horizontal title blocks along any of the four outer edges of a row or
column. Each plot can use the space up to its own axis or legend. Preserve plot
alignment across nested vertical and horizontal stacks. Let separators span the
available outer bounds even when the children have no titles. Title alignment
and separator extension are independent opt-ins.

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
  `frame: "margin"` for reserved, unrotated titles on any side. In this frame
  default to `angle: 0` even on the left and right. Validate unsupported
  combinations after resolving styles, including rotation, negative offsets and
  `reserve: false`. Leave `group`, `bounds` and overlay behavior unchanged.
- Keep `anchor` along the plot edge with its existing direction. For example,
  `anchor: "end"` selects the top of a left edge and the bottom of a right edge.
  For top and bottom, `anchor: "start"` selects the left. Preserve `align` and
  `baseline` for text placement within the block. The outer edge positions the
  complete block. Keep `offset` as a minimum gap to the guides, even when the
  opposite panel leaves more room.
- Extend [SeparatorProps](../../packages/core/src/spec/view.d.ts) with a
  proposed `includePlotMargin: "aligned"`. Horizontal rules use the available
  left and right edges. Vertical rules use the top and bottom edges. Keep both
  boolean modes and the default unchanged.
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
- Keep the existing string and expression types. In the margin frame, place an
  optional single-line subtitle below the single-line heading. Preserve subtitle
  placement in other frames. Multiline text and automatic wrapping are possible
  follow-up work.

### Arrangement and ownership

Use a single rectangle per placement. Each side defines a strip between the
usable outer boundary and the local exterior guides. Its parallel extent follows
the plot, keeping corners free. Preserve the current maximum of each child's
combined requirements independently on each side.

| Title side | Common boundary | Space reserved beyond the guides |
| ---------- | --------------- | -------------------------------- |
| Left       | Column left     | Block width plus gap             |
| Right      | Column right    | Block width plus gap             |
| Top        | Row top         | Block height plus gap            |
| Bottom     | Row bottom      | Block height plus gap            |

1. Measure the heading and optional subtitle as one horizontal text block. Its
   width is the larger displayed width. Its height is the sum of the text
   heights plus subtitle padding when present. Keep the subtitle below the
   heading on all sides. Align the bottom of a bottom block to the outer edge,
   so a subtitle moves its heading up. Reuse font metrics and the
   [truncation helper](../../packages/core/src/data/columnar/kernels/truncateText.js).
   A pixel `limit` caps each string's width. For top and bottom, fit text to the
   allocated plot width without widening the plot. Preserve the full strings for
   search, tooltips, SVG metadata and App view settings.
2. Derive the available rectangle from the allocated row and column slots after
   root padding and shared guides. Pass it through the existing
   [grid child placement](../../packages/core/src/view/gridView/gridChildArrangement.js)
   path independently of title presence. Derive coordinates before arranging
   descendants. Avoid parent walks, global state and dependencies on draw order.
3. Propagate bounds independently by dimension. A single column (`vconcat`) can
   inherit left and right edges when its plots share the horizontal interval. A
   single row (`hconcat`) can inherit top and bottom edges when its plots share
   the vertical interval. An undecorated one-cell wrapper preserves both. At a
   split, use each column's own horizontal bounds or each row's own vertical
   bounds. Derive this from the layout slots so an equivalent grid behaves the
   same. Never borrow a neighbor's space.

   Apply padding and reserved group decorations only on the affected sides. For
   example, a group's left title protects its strip from descendants and their
   horizontal separators without blocking top alignment. Overlay titles and
   inside axes consume no external space. Stop inheritance on a side blocked by
   suppressed overhang, a clipping viewport, an independent facet or structural
   panel. Honor scroll clips and shared guides exactly once.

4. [GridChild.arrangeTitle](../../packages/core/src/view/gridView/gridChild.js)
   knows the viewport and local guide bounds. Subtract local exterior guides and
   the gap from the appropriate side. Exclude shared guides already deducted by
   GridView. Clamp negative dimensions to zero. Use the region directly in
   [TitleView](../../packages/core/src/view/titleView.js) for margin layout,
   avoiding a second application of legacy offsets. Keep the full region
   separate from its text content so future leading and trailing marks can
   consume insets. No icon properties or actions now.
5. Give [SeparatorView](../../packages/core/src/view/gridView/separatorView.js)
   the extended span along the rule for coordinate normalization and
   arrangement. Keep the perpendicular coordinate at the local gap midpoint.
   Preserve clipping policy, ordering and visibility logic. Leave plot
   rectangles, scales, backgrounds and scroll extents alone. In
   `GridView.getLayoutFootprints()`, record the actual margin block directly.
   The legacy `edgeBands` calculation adds overhang to the anchor frame and
   would count an allocated block twice. Check surround corner reuse and hit
   routing with this distinction. Preserve existing chrome identity, picking
   exclusions and disposal. Future interactive decorations would need input
   routing beyond the child's local bounds. The current text remains
   noninteractive.

### Precedents and tradeoffs

[Vega grid headers](https://github.com/vega/vega/blob/v6.4.0/packages/vega-view-transforms/src/layout/grid.js)
coordinate header positions across rows.
[Vega-Lite facet headers](https://github.com/vega/vega-lite/blob/v6.4.3/src/compile/header/assemble.ts)
use that facility. Ordinary side titles in Vega still position the subtitle
beside the title. Borrow the pixel limit for truncation from
[Vega titles](https://vega.github.io/vega/docs/title.html). Use GenomeSpy's
existing placement model and text marks. No external code is needed.

An extra hconcat per row would make the generator own guide layout and
complicate shared axes and dynamic insertion. A fixed title column wastes space
in the unequal-width case. Keep the new logic confined to title and separator
consumers and their shared layout input. Removing these options should leave
ordinary grid sizing and backend code intact.

## Delivery and acceptance

1. **Margin titles.** Add the frame for all four sides with scalar subtitle
   stacking, truncation and accurate footprints. Update the title examples
   below. Exercise a subtitle wider than the heading, unequal axis sizes, a
   constrained width and fixed and growing plot dimensions. Check right
   alignment with a wider right axis in another row. Compare flat and nested
   stacks, local and shared guides, padding and a neutral wrapper. Verify legacy
   side, rotated, bounds and overlay snapshots. Update specification JSDoc,
   schema and the Core changeset. Tentative commit
   `feat(core): align title blocks within available plot margins`.
2. **Separators.** Reuse the rectangle independently of titles. Enable aligned
   separators in both nested examples. Cover hidden rows and columns, group
   titles, title-free groups and an adjacent panel. In SVG verify both endpoints
   and the unchanged gap midpoint for each orientation. Check both legacy
   boolean settings. Update the option reference and changeset. Tentative commit
   `feat(core): extend nested separators to aligned margins`.

The three offline examples use the current grammar. Update their sibling
screenshots when enabling the options. In the
[nested example](../../examples/core/layout/nested-separators.json), headless
SVG at 640 px currently gives left endpoints of 0, 63 and 132 px, then 0 and 69
px with the overview hidden. Enabling aligned separators should give a common
start in both states. In the
[title example](../../examples/core/layout/margin-titles.json), align the title
starts without moving the plot or changing its width. In the
[horizontal example](../../examples/core/layout/hconcat-titles.json), compare a
nested top row with a flat bottom row. Align the tops of the upper blocks and
the bottoms of the lower blocks, including the subtitle. The two vertical rules
in the upper row should reach the same top edge. Keep both rows' plot heights
and axis positions unchanged.

Keep all three examples independent of the tracks branch. Defer docs examples to
a later decision. At integration, run the focused grid, title, layout and shared
example suites. Inspect SVG geometry and all three examples in WebGL at narrow
and wide sizes. Check Canvas2D and WebGPU with the same placements where
available. Compare `title_bounds.json`,
`grid/complex_grid_layout_separators.json` and `grid/scrollable_viewport.json`.
Toggle visibility, resize, insert and remove the widest row and tallest column
header. Expect no stale positions, extra scale domains or changed legacy
placements.

## Final decisions

- Keep explicit heights. Hide the subtitle first, then the heading. Side
  margins retain the intrinsic width of both lines to avoid shifting plots.
- Resolve margin text and font sizes with the parameter runtime. Use the
  existing font registration and measurement lifecycle. Delayed custom font
  loading was not tested separately.
- Pass surplus space down each compatible dimension. Relative offsets preserve
  scrolling. Shared axes sit beside plots and shared legends remain outside.
  Existing layout and export checks cover noninteractive text. Interactive
  controls and multiline text remain outside this change.
