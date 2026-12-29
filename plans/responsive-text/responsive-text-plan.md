# Responsive text transforms

Implemented in the same PR as
[explicit multiline text](../multiline-text/multiline-text-plan.md). A
container-sized annotation should reflow as the plot narrows and recover its
original wording as it widens. Authors should be able to share typography across
the mark, wrapping, truncation and measurement.

Both delivery milestones are complete. See the [journal](journal.md) for
benchmark results, review findings and the final module names. The measurements
favored reusing glyph advances and kerning over caching whole labels. Native
providers continue to measure complete candidates to preserve shaping.

## Contract

```json
{
  "width": "container",
  "height": 120,
  "config": { "style": { "caption": { "size": 13, "fontWeight": "bold" } } },
  "data": {
    "values": [{ "description": "Chromatin accessibility in K562 cells" }]
  },
  "transform": [
    {
      "type": "wrapText",
      "field": "description",
      "as": "label",
      "style": "caption",
      "limit": { "expr": "width - 16" }
    }
  ],
  "mark": {
    "type": "text",
    "style": "caption",
    "align": "left",
    "baseline": "top",
    "x": 0,
    "y": 1,
    "dx": 8
  },
  "encoding": { "text": { "field": "label" } }
}
```

- Both string transforms take a field and write one string per row. Default `as`
  to the input field as in `truncateText`. Use a separate display field to
  retain the original value for tooltips, keys, grouping and scales. Convert
  nullish values to the empty string and other scalars with `String`. Read each
  selected field even at zero width to preserve missing-field diagnostics. Input
  names are paths, while output names are literal root keys. For
  `field: "meta.description"`, specify `as: "label"` to avoid a dotted output
  name. Leave the nested source intact. Format numbers upstream if needed and
  omit `encoding.text.format` on the resulting string. Even `format: ""` runs D3
  numeric formatting after the transforms and can replace a wrapped label with
  `NaN`.
- `limit` is a number or a row-independent ExprRef in logical pixels, required
  for `wrapText`. Keep omission as a no-op for `truncateText`. A finite limit at
  or below zero yields an empty string in both. Reject nonfinite wrap limits and
  retain existing truncation behavior for nonfinite limits.
- Follow `measureText` for all three transforms. Accept a named `style` or
  ordered list, with optional `fontSize`, or require `fontSize` without a style.
  Support numeric and expression sizes. Explicit font, weight, style and size
  override resolved defaults. Preserve existing behavior without a named style.
  Child mark properties and per-row size encodings do not flow upstream. The
  width transform still requires `as` and returns a number.
- A wrap limit is soft. Never split an oversized word, including genomic IDs. To
  cap width in the transform's font metrics, follow wrapping with `truncateText`
  on the display field. Use the same limit and typography and a single-line
  ellipsis. Only truncation takes `ellipsis`. A subsequent `measureText` sees
  the widest displayed line.

## Line breaking

Use a small pure helper beside
[truncateText](../../packages/core/src/fonts/truncateText.js). Treat LF, CRLF
and CR as mandatory breaks using `textLines`. Preserve blank and trailing lines.
Return the original string if no break is added. Otherwise join output lines
with LF. Within a line greedily fit the longest sequence of whole words. Break
at runs of ASCII spaces or tabs, dropping only the separator used for a new
break. Preserve internal spacing and nonbreaking spaces. Keep leading and
trailing whitespace with the adjacent word. Never emit an empty line before an
oversized word. Do not hyphenate or split on punctuation.

Measure complete candidates through the active provider so kerning and shaping
can affect the decision. Test a whole line first and skip tokenization if it
fits. Use substring boundaries, avoid retaining candidate layouts and measure
the cost of repeated prefix scans on long inputs. This is label layout, with no
guarantee of language-specific break opportunities or identical line breaks
across fonts. No new dependency or cache initially.

[Vega's text utilities](https://github.com/vega/vega/blob/1f8b73961d7b80fb36d4653b4396b7fba3a5deb5/packages/vega-scenegraph/src/util/text.js)
split explicit lines and truncate each independently. Keep those concerns
separate. A transform lets downstream operators inspect the displayed string.
Renderer-side wrapping would duplicate measurement across backends and hide the
result from collision layout. Expanding one row per line would change picking
and selection identity.

## Ownership and reactivity

Paths below are relative to [Core source](../../packages/core/src/).

1. Share typography declarations in `spec/transform.d.ts`. Preserve the existing
   exported measure and truncation types and the generated schema's required
   fields. Add `WrapTextParams` to the visualization transform union.
2. Generalize `resolveMeasureText` in `data/columnarOperators.js`. Keep
   `getConfiguredMarkDefaults` in charge of scoped styles and themes, including
   the style composition changes in #1111 and #1112 when integrated. Request the
   font at binding time, pass a bound width function and keep the existing
   readiness barrier in `data/columnarViewBinding.js`. Keep these host-bound
   operations outside worker execution and the bounded analysis API.
3. Share the string column loop in `data/columnar/transforms/truncateText.js`
   between wrapping and truncation. Export through `data/columnar/index.js`.
   Keep the numeric measurement loop separate. Use `bindScalar` for both size
   and limit, declare the union of dependencies as in `displace1D.js`, and read
   both once per run. Use the existing field locator, `derivedFields`,
   `mapBlockField` and physical row indices. Preserve sparse and repeated
   selections, file metadata, facet keys and ordering on untouched columns. Each
   rerun reads upstream input even when replacing a field. Removing wrapping
   should leave reactive truncation independently useful.
4. Let the existing graph invalidate results. The implicit `width` starts at
   zero and updates during `View.arrange` to the inner content width. Bind in
   the plot's scope. A concat's width includes internal spacing and guides.
   `ViewParamRuntime.allocateSetter` creates setters that flush writes. Use the
   existing propagation path for both the first layout and later resizes. No
   resize listener or special expression parser is needed.
5. The view's provider determines breaks. At the same plot width, SVG export
   must use the collector string even when the destination font measures
   differently. A different logical width can update the limit during temporary
   export layout. Check that `GenomeSpy.#beginExportLayout` restores the
   original screen layout and labels. Do not promise that glyphs fit exactly
   when switching font metrics.

An ordinary label in a fixed-height plot can consume its allocated width without
changing that width. The transform does not grow the view, guarantee vertical
fit or change range squeezing. Avoid deriving layout inputs such as scale
domains from a wrapped display field if they could change its own limit. A side
guide could otherwise shrink the plot, change the breaks and resize the guide
again. Title reflow retries do not generally solve dataflow cycles.

Defer automatic title, axis, legend and facet wrapping. In particular,
`view/titleView.js` measures intrinsic margins before fitting the displayed
strings. Future title support could call the pure helper with an independently
specified width. Also defer per-row limits, line caps, rich text and balancing.

## Delivery and acceptance

1. **Reactive typography and truncation** —
   `feat(core): support styles and reactive limits in truncateText`. Extend the
   existing binding and operator. Check the generated schema for legacy numeric
   specs and both style forms. Extend the headless tests near
   `data/columnar/transforms/measureText.test.js` with style precedence, a
   shared size parameter, changing limits, omitted limits and per-line ellipsis.
   Verify generated axis and legend truncation still works. Document the shared
   font contract and the distinction between absent and nonpositive limits.
2. **Wrapping** — `feat(core): wrap text fields to reactive pixel limits`. Add
   the grammar, helper and string operator. Test exact fits, hard breaks,
   whitespace, oversized identifiers, nulls and narrow-to-wide restoration.
   Extend `data/columnar/mapBlockField.test.js` for selected rows and
   overwritten keys. Cover a nested input with a flat output and an absent input
   at zero width. Exercise wrap → truncate → measure with an intervening filter
   to confirm the contract survives a changed selection. Publish a live
   resizable example under `examples/docs/grammar/transform/`, link it from the
   text mark and transform docs, include the transform in `zensical.toml`,
   refresh generated type links and update the Core changeset for the PR.

For integration, use `rendering/svg/index.js` to check a fresh headless first
draw and narrow-to-wide redraw. Each draw must show the current lines without an
extra render to clear stale results. In the browser, export at the screen width
and at a narrower logical width, then verify restoration. Resize a real
container from wide to narrow and back, including a width below the inset.
Verify the resulting collector strings after parameter propagation, line
positions in SVG and picking the same datum on both lines. Exercise WebGL and
Canvas in a browser and smoke-test WebGPU. Recheck
`examples/docs/grammar/transform/measure-text/measure-text-table.json` and
`examples/docs/grammar/title/margin-titles.json`. Confirm that unchanged limits
and sizes do not rerun wrapping on unrelated paint updates. Compare minified and
gzip sizes for the prebuilt Core bundles and measure resize cost on dense labels
before considering caching. The open performance question is whether repeated
labels justify a bounded per-run cache.
