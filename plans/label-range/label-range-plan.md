# Display labels for discrete scales

[Issue #912](https://github.com/genome-spy/genome-spy/issues/912) proposes one
mapping for guides and tooltips. A reader hovering over a `Pr-A` interval in the
[ChromHMM example](../../examples/docs/examples/genomic-data/chromhmm-epilogos.json)
should see “Active promoter” in both tracks and in the legend. The dataflow must
still count, join, filter and select `Pr-A`.

## Implementation outcome

The branch delivers discrete labels and the ChromHMM example. Three vertical
columns keep more tissue rows visible. Narrow screens may clip the legend. The
identity color experiment is deferred. Configured tooltip fields match direct
color fields by parsed path. Automatically flattened rows still lose the
distinction between literal dots and nested fields.

## Contract and ownership

- Add optional `labelRange?: string[]` to `packages/core/src/spec/scale.d.ts`.
  For nominal or ordinal data, pair entries by index with an explicit literal
  domain on ordinal, band and point scales. Require equal lengths and unique
  domain values. Allow repeated labels. Reject dynamic domains, inferred domains
  and unsupported types with actionable errors. Existing specs without labels
  retain their formatting.
- Use normal scale-property merging for label arrays. Validate the resolved
  labels against the explicit domain sources before union. Different domain
  orders would pair codes with the wrong labels and are rejected. Keep label
  metadata out of Vega scale configuration.
- Let `scales/scaleResolution.js` own a typed value-to-label Map for the
  lifetime of the resolved properties. Rebuild on property invalidation. Lookup
  returns undefined for unknown values. Build the mapping before tick filtering
  or viewport changes. Preserve numeric and string keys separately. No
  additional serialized state or renderer lookup.
- Prefer the mapped label when available, falling back to existing formatting.
  [Vega-Lite's legend labelExpr](https://vega.github.io/vega-lite/docs/legend.html#legend-properties)
  offers guide-specific formatting. A scale mapping lets different fields and
  guides share one definition without repeating an expression.

## Milestone 1 — Discrete guides and tooltips

Tentative commit
`feat(core): share discrete scale labels across guides and tooltips`.

Use the resolution lookup in `data/sources/lazy/legendEntriesSource.js` and
`axisTickSource.js` before text measurement. Keep the existing raw `value` in
`view/legend/legendEntries.js` and tick positions. Account for label changes
when comparing cached entries. For guides surviving a configuration change, use
the existing configuration signal to republish and remeasure labels even when
domain keys stay unchanged. Dispose subscriptions with the guide. Test a
label-only replacement through the supported view lifecycle.

In `scales/legendResolution.js`, require equal label mappings as well as equal
fields and domains when merging symbol channels. Keep separate guides if only
shape has labels or the labels conflict. Verify a shape-only mapping survives
alongside color, and identical mappings still yield one key.

The default handler in `tooltip/dataTooltipHandler.js` resolves the label
alongside the swatch for a directly encoded color, fill or stroke field. Keep
raw context rows intact for custom handlers. Preserve explicit numeric formats.
No other channels or expression dependencies generate automatic tooltip labels
or extra rows. For explicit lookup, `scaleLabel('color', datum.state)` uses the
existing channel helpers in `utils/expression.js`. Depend on
`getConfigurationRef()` for this static lookup so panning alone does not
invalidate expressions. Return the raw input on a miss. Verify scoped access
through the configured tooltip accessor and reject invalid channels as for
`scale()`.

Exercise the real shared resolution with two differently named fields. Check
symbol text, swatches, raw legend selection, configured and default rows,
explicit formats and helper lookup. Zoom a band axis until its first category is
hidden and verify the remaining ticks still match. Cover invalid pairs, mixed
numeric/string keys, omitted labels and unmapped values. Check headless SVG and
normal rendered guides use the same text. Document format precedence,
restrictions and helper semantics in `docs/grammar/scale.md`, the tooltip
section of `docs/grammar/mark/index.md` and `docs/grammar/expressions.md`.
Regenerate schema and add a Core minor changeset.

## Milestone 2 — ChromHMM and Epilogos

Tentative commit
`docs: name chromatin states in the ChromHMM and Epilogos example`.

Add one `labelRange` beside `vconcat[0].scales.color.range`, preserving the
domain, palette and order. Use these names based on the
[UCSC mm10 state key](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=mm10&g=encode3RenChromHmm).
Keep the dataset's uppercase `NS` even though UCSC prints `Ns`.

| Code  | Display label                       |
| ----- | ----------------------------------- |
| Pr-A  | Active promoter                     |
| Pr-W  | Weak promoter                       |
| Pr-B  | Bivalent promoter                   |
| Pr-F  | Promoter flank                      |
| En-Sd | Strong TSS-distal enhancer          |
| En-Sp | Strong TSS-proximal enhancer        |
| En-W  | Weak enhancer                       |
| En-Pd | Poised TSS-distal enhancer          |
| En-Pp | Poised TSS-proximal enhancer        |
| Tr-S  | Strong transcription                |
| Tr-P  | Permissive transcription            |
| Tr-I  | Transcription initiation            |
| Hc-P  | Polycomb-associated heterochromatin |
| Hc-H  | H3K9me3-associated heterochromatin  |
| NS    | No significant signal               |

Rename both “State code” tooltip titles to “Chromatin state”. Keep the upper
`state` and lower `name` field definitions and the single lower legend. Keep the
coverage, background lookup, S1 calculation and tissue axis unchanged. Explain
the shared mapping in the adjacent docs page under GenomeSpy Features. Follow
`examples/README.md` and validate the shared example against the schema.

At the 480 px docs embed, check long labels at desktop and narrow widths. Keep
the agreed three-column layout even when the narrow embed clips it. Hover both
panels at the marked Gata4 start, checking active promoter in heart and
Polycomb-associated heterochromatin in forebrain against the legend and pooled
segments. Confirm the latter still reports 49 of 66 profiles, with unchanged
numeric formats. Pan to another window and verify all 15 entries remain in order
even when some states are absent.

## Deferred work

The BED identity color example in #912 needs separate decisions about unlisted
colors and interactive selection of computed values. Numeric identity scales and
direct color passthrough with `scale: null` retain their existing behavior. Keep
the issue open for this follow-up.
