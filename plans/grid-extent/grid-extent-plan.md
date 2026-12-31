# Spanning axis grids

Genome browsers and stacked quantitative charts often need continuous tick
lines through gaps. A JBrowse-like group can include arcs and coverage inside
a nested stack. UCSC uses [fixed spacing](https://github.com/ucscGenomeBrowser/kent/blob/master/src/hg/hgTracks/hgTracks.c).
Keep GenomeSpy grids attached to ticks so they follow zoom and authored values.
No fixed spacing, theme changes, annotation changes or ruler fixes here.

## Contract and ownership

Add `gridExtent: "view" | "container"` to Core axis options and configuration.
Omission keeps today's per-plot grid. Container extent requires a shared x
axis on vconcat or shared y axis on hconcat and aligned plots. Share the
axis through each nested stack. Reject incompatible axes or projections
clearly instead of guessing. No auto fallback. Grid and chromGrid still
control visibility. Chromosome lines and alternating fills travel together.
The shared axis host supplies style defaults. A single grid cannot honor
different grid colors in different tracks.

[AxisResolution](../../packages/core/src/scales/axisResolution.js) already
identifies the host. Scale sharing alone permits several axes. Reuse
[GridView](../../packages/core/src/view/gridView/gridView.js)'s shared axis
sync, traversal and disposal for one AxisGridView per enabled spanning
axis. Suppress [child grids](../../packages/core/src/view/gridView/gridChild.js)
by the effective axis identity, including through nested containers. Check
participating plots, since an intermediate container may inherit the outer
axis while its children own independent axes. A compatible new track must
work without reconfiguring siblings. Empty stacks have no lines.

Use current layout items and the same inset bounds as the shared axis.
Keep the normal grid decoration order and zindex. Nested opaque backgrounds
may cover an ancestor grid. Avoid a second pass, previous-frame geometry
and foreground annotations. The ordinary grid view supplies tick data and
marks for all renderers. No changes to persistence or interactions.

## Milestones

1. **Core and grammar** — `feat(core): span shared axis grids across track stacks`.
   Extend BaseAxis, shared guide construction and layout. Cover aligned
   nested vconcat, hconcat, scope errors, defaults and resize in headless
   layout tests. Check schema generation and Core types. Document the
   property in type comments. No migration.
2. **Integration and examples** — `docs(core): demonstrate continuous grids across nested tracks`.
   Add a rendered grammar example and explain axis sharing, backgrounds
   and config scope. Check actual SVG lines, shared ticks and paint order,
   dynamic tracks and genomic grids where relevant. Include a minor
   changeset. Run focused suites, lint and release checks.

## Risks and review

Check visibility changes, independent nested axes, hidden or removed
tracks, config overrides and lateral overhang on first layout. Verify that
underlays do not depend on frame order. Decide how to reject unsupported
mixed compositions at the earliest point with reliable information.
Review both milestones together and measure production lines against the
branch base before and after simplifying. Preserve existing per-view
behavior and avoid adding any renderer-specific path.

## Review decisions

- Use the resolved shared AxisView properties, including named styles and
  orientation. Child-scoped config cannot override a container grid. Keep
  per-plot styling for view extent. Check a conflicting local style.
- Use GridChild.getAxisCoords on current viewports. Span the first to last
  plot including internal gaps, excluding outer margins and guide overhang.
  Reject misaligned ranges and scrolling along the shared dimension.
  Check the first layout and first resize with a nested perpendicular axis.
- Guide refresh can start at an inserted subtree. Refresh the owning axis
  and affected existing grids when insertion or removal switches extent.
  Exercise the sole contributing member coming and going. Check nested
  mutations and avoid unconditional reconstruction of unrelated chrome.

## Outcome

Both milestones are implemented. The [example](../../examples/docs/grammar/composition/concat/grid-extent.json)
is checked against the schema and rendered to SVG. The layout tests cover
both stack directions, nested axes, ownership changes, declared scales
and resize. Guide setup rejects incompatible axes and viewports. Layout
checks the final plot spans because differing aspect ratios can otherwise
misalign a horizontal stack. Ordinary grid placement stays the default.
See [the journal](journal.md) for the review findings and ruler follow-up.
