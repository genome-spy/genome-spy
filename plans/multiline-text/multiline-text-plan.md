# Explicit multiline text

Implemented in Core on top of [margin titles in #1109](https://github.com/genome-spy/genome-spy/pull/1109).
A narrow genome track should accommodate a descriptive heading and subtitle
without forcing all tracks to reserve the width of an unbroken sentence.
Keep the line breaks under the author's control.

```json
{
  "title": {
    "frame": "margin",
    "orient": "left",
    "anchor": "middle",
    "align": "right",
    "text": "Chromatin\naccessibility",
    "subtitle": "ATAC-seq\nK562 cells",
    "subtitlePadding": 4,
    "limit": 110
  }
}
```

The same capability should work on an ordinary text mark. An expression can
omit absent parts before inserting breaks.

```json
{
  "mark": { "type": "text", "baseline": "middle" },
  "encoding": {
    "text": { "expr": "join(compact([datum.gene, datum.transcript]), '\\n')" }
  }
}
```

## Contract

- Recognize LF, CRLF and lone CR after formatting strings from literals,
  fields and expressions. Preserve spaces and blank lines, including a trailing
  break. Empty input draws nothing. A blank line consumes one advance and emits
  no glyphs. Preserve existing scalar formatting and null semantics.
- One datum produces one logical label with one anchor, selection identity
  and tooltip. Preserve the source in the dataflow and in `View.getTitleText()`.
  Search, App menus and accessibility captions can collapse breaks to spaces
  for presentation. Fitting affects only the displayed value.
- Align every line independently to the same left, center or right anchor.
  Top anchors the first line, middle centers the stack, bottom anchors the last
  line. Alphabetic and its baseline alias use the last baseline. Apply local
  offsets and rotation once around the anchor. Fit, flush, squeeze, fade and
  clip the label as a unit.
- Start with an advance of 1.2 times the effective font size. For N lines,
  add (N − 1) advances to the existing single-line height. In downward local
  coordinates shift the first line by zero, minus half that addition, or minus
  the full addition for top, middle or bottom/alphabetic respectively.
  The widest displayed line sets width. Project the block once for rotation.
  Preserve each backend's existing one-line metrics and placement.

  Share only the extra baseline span across height calculations. Title and
  axis overhang add it to the provider's measured height. Range fitting,
  axis overlap and legend rows add it to nominal font size where they already
  use that size. For example, headless font height at 12 px is about 10.9 px.
  With two lines, overhang uses 10.9 + 14.4 px and nominal fitting uses
  12 + 14.4 px. A single line adds zero in both cases.
- Keep `logoLetters` a single-cell mode. Reject multiline logo input clearly
  at text preparation. Preserve ordinary multi-character logo behavior.

This follows the semantics of CSS [preformatted text](https://www.w3.org/TR/css-text-3/#white-space-property)
and unitless line spacing, omitting extra space above and below the stack.
[Vega's text utilities](https://github.com/vega/vega/blob/1f8b73961d7b80fb36d4653b4396b7fba3a5deb5/packages/vega-scenegraph/src/util/text.js)
and [mark](https://github.com/vega/vega/blob/1f8b73961d7b80fb36d4653b4396b7fba3a5deb5/packages/vega-scenegraph/src/marks/text.js)
provide precedent for per-line truncation and one rotated box. Vega-Lite
[passes text values through](https://github.com/vega/vega-lite/blob/f0e76dfc7efa720817249f612f66599e2ca5ead4/src/compile/mark/encode/text.ts).
Choosing block alignment avoids compensating for first-line anchoring in guides.

## Ownership and implementation

Paths below are relative to [Core source](../../packages/core/src/).
Keep `Scalar`, `TextDef`, ExprRefs, column storage and the view hierarchy intact.
Generating a row or view per line would multiply identities, break range fitting
and require dynamic topology for reactive text. A retained text scene graph
would duplicate geometry for dense labels.

### Shared measurements

Keep font loading and glyph metrics with the existing providers and respect
`ColumnarViewBinding` font readiness. Extend `fonts/textMetrics.js` with small
functions for line traversal, advance, baseline adjustment and block measurement.
Keep the single-line branch allocation-free in rendering and width-only loops.
Allow measuring lines without materializing a persistent layout per label.
Use provider methods with their receiver intact. Retain deterministic headless
metrics and reuse `getProjectedTextExtent`.

Move the reusable truncation logic from `data/columnar/kernels/truncateText.js`
beside measurement so views and transforms share one width policy. Truncate
each line independently before taking the maximum. Preserve the existing
ellipsis and limit rules. Keep `measureText` a numeric width transform and
`truncateText` a string transform. Neither is currently an expression function.
Keep style and size dependencies in `data/columnarOperators.js`. Width-only
consumers such as scored label selection need no new columns.

### Renderers

- In `rendering/immediate/marks/text.js`, extend `visitTextInstances` to fit
  and cull the block once. Reuse its mutable instance and rotated bounds for
  Canvas picking. Draw lines inside one Canvas transform. Emit one SVG text
  element with explicitly positioned tspans, preserving whitespace and blank
  line offsets. Provide a readable accessible name with word separation.
  Count one occurrence for hybrid export. Retain the single-line SVG output.
- In WebGL, retain `bindGeometryText` and the character count as an allocation
  bound. In `gl/dataToVertices.js`, have `TextVertexBuilder.writeRange` reset
  the pen per line, skip delimiters and place glyphs in font-size units.
  Update attributes and facet ranges once for the contiguous vertices of each
  datum. Preserve glyph-quad picking. Point-anchored text needs no new buffers.
- For ranged WebGL text, `marks/text.vertex.glsl` currently assumes one unit
  of height in `calculateRotatedDimensions`. Use maximum width and one plus the
  extra height in font units even for x-only ranges, since rotation mixes axes.
  Try a vec2 input with width and extra height. A one-component binding supplies
  zero for the missing second component. Widen only mixed or multiline ranged
  batches. Recreate buffers and the VAO when component counts change because
  `WebGLMark.updateBufferInfo` currently checks only vertex capacity. Verify
  this approach before committing to it. An extra float across six vertices
  costs 24 MB per million allocated characters. Avoid a new shader variant
  per data revision. Removing unused width storage is optional separate work.
- WebGPU already splits LF and retains string indices in
  [outline layout](../../packages/webgpu-renderer/src/fonts/outlineTextLayout.js).
  Its advance uses natural font line spacing and its height includes a full
  advance per line. Verify unequal-width alignment and range fitting through
  the public renderer API. Translate Core's proportional advance consistently
  or improve the renderer's public contract and tests there first. Keep
  renderer imports within `rendering/webgpu` and Core concepts out of the
  renderer. Retain one string per datum and cached series updates.

### Titles and composition

Generalize `view/titleView.js` measurement from single lines to two independently
styled blocks. Keep at most two generated marks. Resolve effective typography
once for measurement and drawing through the existing title config, named
styles and group-subtitle precedence. Register fonts before layout.

For margins, reserve the larger width on either side or the combined height
above or below, plus the offset. Include subtitle padding once between present
blocks. Preserve the zero rotation requirement. First measure with the authored
limit. During arrangement fit each line to the smaller of the limit and actual
slot width. Hide the entire subtitle before hiding the entire heading when
height is insufficient. Keep the intrinsic side width stable. Anchor the visible
group, align lines within it and publish fitted strings only when changed.
Recompute from the originals on growth.

For group and bounds frames, preserve orientation, projected perpendicular
stacking, offsets and overlay behavior. Replace estimates based on expression
source and fallback sizes with evaluated values for reserved titles. Refresh
both reservation and child placement when geometry changes. Existing ordinary
child offsets are computed at construction. Bind after required scales exist,
retain the labeled plot's parameter scope and dispose subscriptions with the
view. Paint changes must not trigger measurement. Preserve #1109's plot size
expressions that settle, including a label showing the plot width.

Treat unstable size-dependent reservations as unsupported. For example, a top
title that adds a line above 100 px of plot height can reduce that height below
100 px and immediately remove the line. A new reflow from a title listener can
escape both the grid constraint loop and the canvas size check. During a
layout update, settle changes to the rounded title reservation within a bounded
pass loop owned by the layout caller. Reuse the existing canvas settlement
budget for live layout. A title change during arrangement must mark that pass
dirty instead of independently scheduling another frame. Stop when reservations
are stable. On exhaustion report the affected title and fail the layout.
Keep this local to layout, with no expression dependency solver. Verify a
threshold-crossing example terminates with a diagnostic, a stable width label
still updates on resize, and a later external resize starts a fresh update.
Exercise the same policy for headless arrangement and temporary export sizes.

Leave grid allocation, nested margin propagation, scrolling, aligned separators
and standalone SampleView fallback with the existing owners. Preserve facet
header batching and restrictions on margin frames.

## Delivery and verification

1. **Explicit marks and titles.** `feat(core): render explicit line breaks in text marks and titles`
   Deliver the shared measurements, transforms, renderers and title changes
   together. Cover unequal lines, blank lines, rotation, reactive size and text,
   width truncation and narrow-to-wide restoration in headless and SVG tests.
   Extend the WebGL spaces and facet range case and test picking both lines,
   clipping and same-capacity buffer transitions in a browser. Document newline
   semantics, the logo restriction and migration for existing embedded breaks.
2. **Guide layout.** `feat(core): size axes and legends for multiline labels`
   Keep the public width transform unchanged. Derive extra baseline span
   from the displayed label after truncation in the existing guide kernels.
   Pass an internal numeric column only if repeated reads warrant it.
   Use per-label dimensions in `view/axisView.js` and
   `data/columnar/kernels/axisLabels.js` for overlap,
   flushing and maximum projected extent. Keep title fitting and auto-extent
   growth rules. In `view/legendView.js` and
   `data/columnar/kernels/legendLabelLayout.js`
   measure titles and gradient labels and pack rows by the larger of symbol
   and nominal label heights including the extra span. For multiline symbol
   legends, propagate the maximum packed bottom edge (`entryY + entryHeight`)
   through `getMeasuredLabels` into both `getLegendExtent` and
   `getStackedLegendParallelSize`. The last center plus half a font size
   misses the lower line. Keep gradient measurement separate. Verify a final
   two-line row fits and its lower line selects the right entry. Check rotated
   mixed-height ticks, gradient allocation, batched facet headers and unchanged
   single-line placement, including oversized legend symbols.
   Document guide examples. Since guides generate
   ordinary marks, complete both milestones before releasing newline semantics.

Run the [nested track example](../../examples/docs/grammar/title/margin-titles.json)
with unequal axes and multiline subtitles, then resize, scroll, toggle tracks
and export. Check the [horizontal example](../../examples/core/layout/hconcat-titles.json)
and a rotated ranged label across WebGL, WebGPU, Canvas2D and SVG. Compare
logical placement and line counts, allowing font differences. Compare geometry
build time, uploaded bytes and steady pan/zoom on the same dense single-line
workload before and after, then mix in sparse multiline labels. Require unchanged
single-line attribute storage and no per-frame retained geometry rebuild.
Review release impact and add the Core changeset with implementation.

## Final scope

Both milestones and configurable line height are complete. See the
[implementation journal](journal.md) for review outcomes and the cost of
building WebGL geometry. The [responsive text plan](../responsive-text/responsive-text-plan.md)
and [measurement results](../responsive-text/journal.md) cover the separate
wrapping transform and reactive truncation. After integrating the new style
resolution on master, the group-subtitle style supplies a fallback line height
when a title has no subtitle-specific override.

## Deferred decisions

- Keep arrays, custom delimiters and guide formatting expressions outside this
  change. Literal array sugar could normalize at ingress if justified.
- Keep `limit` for truncation. Automatic wrapping changes height as available
  width changes. Axes, legends and nested plots may then alter that same width.
  Explore an independently fixed wrapping width first in a separate project.
- Styled spans require run metrics, font changes and interaction semantics.
  Keep them separate. Removing explicit breaks should touch text and guide
  consumers only, leaving scale resolution, column storage and grid logic intact.

## Follow-up · Configurable line height

Expose positive finite `lineHeight` (number or ExprRef) on text marks including
styles, plus title `lineHeight` and `subtitleLineHeight`. Use a unitless
multiplier like CSS so encoded sizes and range squeezing scale together. Keep
the default 1.2. Axis and legend layout retain their existing fixed advance,
including when ordinary text defaults change. Do not introduce a channel or
expand rows. One wrapped datum should still be one picked label.

In one milestone, route the resolved value through block metrics, WebGL
geometry, WebGPU multiline configuration and immediate rendering. Verify live
spacing changes with unchanged text and size, picking, SVG positions and title
reservation. The Lorem ipsum example should share the parameter with its
visible-line count. Width measurement and word breaking stay independent.
