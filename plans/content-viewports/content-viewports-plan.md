# Let a scrollable viewport follow its content

[Issue #1145](https://github.com/genome-spy/genome-spy/issues/1145) proposes a
Core sizing option for plots whose row or column count changes. This plan
targets one additive Core PR. It requires no Tracks changes.

## Outcome

Both milestones are complete in `53d9c344d` and `b2f7068e1`. The independent
review led to overflow clipping and empty facet coverage plus clearer limits in
`42c93d857`. The simplification pass removed intermediate sizes. View and
GridView share the content viewport guard and the existing fixed extent
calculation. App rejects the new basis on its own sample scroller.

Focused tests, type checks, schema generation, lint and release checks passed.
Chromium showed 60, 200 and 200 px viewports for 3, 10 and 15 rows. Cooperative
wheel input moved the overflowing plot and passed through after it shrank.
Legacy resizing and anchored dragging still worked. Root wrapping and general
concat preferred sizing remain outside this change.

## Author contract

In a vertical concat, give an unpadded heatmap 20 px rows and show at most ten
rows at a time.

```json
{
  "height": { "step": 20 },
  "viewportHeight": { "basis": "content", "maxPx": 200 }
}
```

| Rows | Content | Viewport | Scroll range |
| ---: | ------: | -------: | -----------: |
|    3 |   60 px |    60 px |         0 px |
|   10 |  200 px |   200 px |         0 px |
|   15 |  300 px |   200 px |       100 px |

Apply the same rule to `viewportWidth`. For each requested dimension, measure
the full content extent C in the current layout pass, then reserve a fixed
viewport V = clamp(C, minPx, maxPx). Its range is max(0, C − V). The parent
allocates this fixed demand even if the container has less room. Bounds default
to zero and no upper limit. With neither bound the explicit viewport still
enables clipping. With `minPx: 80` and three rows, keep the 60 px content and
leave 20 px above it for `anchor: "end"` or below it for the default start.
Preserve the current edge distance and reset it when overflow disappears.

The distinction between intrinsic demand and constraints follows
[CSS sizing](https://www.w3.org/TR/css-sizing-3/#valdef-width-max-content).
GenomeSpy already measures the plot. A single fixed request fits its flex
allocator without introducing CSS sizing modes. Bounds alone must keep their
existing implicit growth weight of one. Reading the arranged height in a
viewport expression would lag behind data changes, as reported in the issue.

### Which content qualifies

- Decide per dimension from the owning view's effective demand. Accept fixed
  sizes (including zero), explicit and configured steps, and independently
  evaluated numeric expressions. Allow a growing width alongside capped height.
  Reject positive growth in the requested dimension, including a bounded growing
  size or an expression returning `"container"`. Recheck on changes.
- For a nested grid, use its measured outer demand including spacing and
  internal guides. A fixed outer size can allocate space to growing children. An
  inner viewport contributes its own reservation. Preserve the parent's existing
  handling of external overhang, padding and shared slots. A larger cell shared
  with another child does not stretch a fixed viewport.
- Keep width-derived aspect-ratio heights on the existing grid preparation path,
  including nested plots. Recompute the cap when measured height changes before
  final placement. Preserve the existing ban on viewport widths there.
- A numeric result alone cannot prove independence. For the viewport owner's own
  size and step expressions on the requested axis, reject direct or derived
  references to layout-owned size parameters. Follow bound references and their
  defining expressions as in `View.#validateVisibilityInputs`. Preserve ordinary
  user parameters named width or height. Keep this check local to the new mode.
  Do not copy visibility's scale-domain restrictions or introduce a general
  cycle detector.
- Nested compositions supply measured sizes. Authors must ensure descendant
  sizes are available before arrangement. Core checks the aggregate growth and
  the owner's expressions only. It cannot infer dependencies from a child's
  numeric result. Avoid scanning the subtree, which would also reject
  expressions hidden behind a fixed inner viewport. Document this limit and
  verify that such a viewport contributes only its fixed size.

Existing viewport hosts and restrictions apply, including facets, layers,
surrounds and transposed imports. Use an actual scrolling parent in examples.
Leave root wrapping, scale zoom, lane styling, empty-lane policy and zoom hints
outside this change. No new state, persistence or renderer API is needed.

## Implementation and acceptance

### 1. Resolve the viewport and arrange its full content

Tentative commit — `feat(core): size scrollable viewports from measured content`

- Extend only `ViewportSizeDef` in
  [view.d.ts](../../packages/core/src/spec/view.d.ts). Share the anchor. Allow
  only `basis: "content"`, optional bounds and anchor in the new variant. Try
  `basis?: never` on legacy variants and `px?: never` and `grow?: never` on the
  content variant. Omit `expr` from that variant so the presence check still
  narrows. Verify that inside `"expr" in v`, `v.expr` assigns to `string`, and
  otherwise `v.px` remains readable. Check mixed literals and generated schemas
  before settling on the representation.
- In [View](../../packages/core/src/view/view.js), recognize the discriminant
  before generic size parsing, expression registration and anchor checks. Reject
  unknown bases, use on ordinary dimensions, and combinations with `px`, `grow`,
  `step` or `expr`, even when zero. Require finite nonnegative bounds with min ≤
  max and a valid anchor. Report a view-specific error. Keep legacy numeric,
  container, expression, flex and omitted paths intact.
- Resolve from the existing `getSize()` result in `getViewportSize()`. Normalize
  numeric zero to a fixed size before property reads. Use
  [getSizeDefMinPx and clampSize](../../packages/core/src/view/layout/flexLayout.js)
  for fixed demand and viewport bounds respectively. Return a fixed size with
  zero growth. Reuse measurement invalidation and reflow subscriptions even if
  the cap stays unchanged.
- In [GridView](../../packages/core/src/view/gridView/gridView.js), pass the
  same effective full extent to content placement and scrollbar updates. Use the
  same flex helper for both reads. Keep viewport placement and clipping on V.
  Avoid a global change to flex parsing or legacy explicit viewport placement.
  In particular, a leaf with `{ px: 200, maxPx: 60 }` under a 100 px cap needs C
  = V = 60. For a concat, respect its existing preferred-size and child-minimum
  rules. `combinePreferredAndContentSize` can retain 200 even after a maximum
  of 60. Treat the resulting grid demand as authoritative and isolate any
  correction to general concat sizing in a separate issue.
- Extend
  [scrollAnchoring.test.js](../../packages/core/src/view/gridView/scrollAnchoring.test.js)
  using real parent layout. Exercise both axes and change demand from short to
  overflowing, still overflowing, zero and short. On the first arrangement check
  the next sibling, content extent, range and end offset. Include manual
  scrolling, a minimum and a representative SVG clip. Check a styled step with
  gaps, reactive numeric zero, invalid inputs and bounds-only resizing.
- Verify a zero-spacing parent containing a nested vertical concat of 60 and 80
  px plots with 10 px internal spacing. A 100 px cap gives 150 px content, 50 px
  range and a sibling at 100 px without guides. Also exercise a fixed grid with
  a growing child, an outer facet receiving its first cells and a square plot
  resizing from 60 to 150 px wide under that cap. Check direct and indirect
  layout dependencies, and a user-defined namesake parameter. Keep the schema
  JSDoc and a minor Core feature changeset with this change.

### 2. Publish and verify the grammar example

Tentative commit — `docs(core): demonstrate capped heatmap viewports`

Update
[Scrollable viewports](../../docs/grammar/composition/concat.md#scrollable-viewports)
to explain the viewport-only option alongside bounds-only growth. Include a
runnable nested heatmap with adjustable row count, end anchoring and a following
track. Explain the measurable-axis requirement and host limits. Existing
specifications need no migration.

Run focused Vitest suites with the agent reporter, workspace type checks, lint
and `npm run build:schemas`. Validate representative accepted and mixed objects
against both Core and App schemas and TypeScript. Reuse the
[schema tests](../../scripts/generateSpecSchema.test.mjs). Check relational
bounds at runtime. Verify the docs example in a browser at 3, 10 and 15 rows,
scroll to the far edge and shrink again. Confirm row pitch, clipping, sibling
placement and wheel handoff when overflow disappears. Resize the existing
[container example](../../examples/docs/grammar/composition/concat/scrollable-viewports.json)
and scroll the
[anchored grid](../../examples/docs/grammar/composition/concat/viewport-anchors.json)
to check legacy behavior. Run release checks against the complete feature diff.
No changeset is needed for this plan alone.
