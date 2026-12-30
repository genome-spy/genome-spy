# Display labels for discrete scales

[Issue #912](https://github.com/genome-spy/genome-spy/issues/912) proposes one
mapping for guides and tooltips. A reader hovering over a `Pr-A` interval in the
[ChromHMM example](../../examples/docs/examples/genomic-data/chromhmm-epilogos.json)
should see “Active promoter” in both tracks and in the legend. The dataflow must
still count, join, filter and select `Pr-A`.

## Implementation outcome

All three milestones are implemented. The ChromHMM legend uses three vertical
columns at the user's request. Narrow screens may clip it. The categorical
identity key is exhaustive, so unlisted colors are unmapped. Use `scale: null`
for unrestricted color passthrough. Legend selection uses a formula-derived
field. Direct selection projections on expressions remain outside this change.

Chromium checks covered matching legend and tooltip text in both tracks, 49 of
66 profiles in Hc-P at the landmark, and a BED legend click selecting `#ff0000`.
Review fixes guard against inherited reversal, labels inherited from
configuration and inactive expression branches.

## Contract and ownership

- Add optional `labelRange?: string[]` to `packages/core/src/spec/scale.d.ts`.
  Pair entries by index with an explicit literal domain on ordinal, band and
  point scales. Require equal lengths and unique domain values. Allow repeated
  labels. Reject dynamic domains, inferred domains and unsupported types with
  actionable errors. Existing specs without labels retain their formatting.
- In `scales/scalePropsResolver.js` validate the pair before domain union.
  Require a single ordered domain across explicit contributors when labeled.
  Allow unlabeled children to inherit a pair from view-level `scales`. Reject
  conflicting mappings even when the label arrays happen to match. Keep label
  metadata out of Vega scale configuration in `scale/scale.js`.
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
alongside color, and identical mappings still yield one key. Treat identical
mappings for the same field as unambiguous in tooltips.

For default public rows in `tooltip/tooltipContext.js` and configured field rows
in `tooltip/configuredTooltipRows.js`, match a direct field to a unique label
mapping on the mark. Use the normalized accessor's direct field and
`scaleChannel` from `encoder/accessor.js` so a fill derived from color still
finds the shared color scale. Apply the same lookup to ordinary and raster cell
tooltips, leaving generated index and genomic rows alone. Preserve source
fields, swatches, titles, field visibility and raw handler data. Leave ambiguous
matches, explicitly formatted rows and authored expressions alone. Never infer a
field mapping from an expression's dependencies. For explicit lookup add
`scaleLabel('color', datum.state)` to the literal-channel helper machinery in
`utils/expression.js`. Depend on `getConfigurationRef()` for this static lookup
so panning alone does not invalidate expressions. Return the raw input on a
miss. Verify scoped access through the configured tooltip accessor and reject
invalid channels as for `scale()`.

Exercise the real shared resolution with two differently named fields. Check
symbol text, swatches, raw legend selection, configured and default rows,
ambiguous fields and explicit helper lookup. Zoom a band axis until its first
category is hidden and verify the remaining ticks still match. Cover invalid
pairs, mixed numeric/string keys, omitted labels and unmapped values. Check
headless SVG and normal rendered guides use the same text. Document format
precedence, restrictions and helper semantics in `docs/grammar/scale.md`, the
tooltip section of `docs/grammar/mark/index.md` and
`docs/grammar/expressions.md`. Regenerate schema and add a Core minor changeset.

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

## Milestone 3 — BED identity colors in #912

Tentative commit `feat(core): support categorical identity color legends`.

This is independent of the ChromHMM rollout. In a headless probe the numeric
identity scale converted all three hex domain entries to NaN. An ordinal scale
with matching domain and range preserved listed colors but returned undefined
for an unlisted color. The explicit key is exhaustive. This uses the existing
ordinal rendering path in SVG, WebGL and WebGPU.

Limit this extension to nominal or ordinal color channels with explicit CSS
color domains. Preserve numeric identity behavior. Verify both labeled and
unlabeled symbol keys, unlisted colors, missing values and panning. For the
issue's expression encoding, derive a default labeled row from the unscaled
encoder input, respecting public field visibility and explicit tooltip
overrides. Test packed and comma-separated BED colors, including a custom
`scaleLabel('color', bedColor(datum.reserved))` row.

`view/legend/legendBinding.js` requires a discrete scale and
`selection/categorySelection.js` requires a field. Ensure the identity key
qualifies for categorical binding. Document and test a formula-derived RGB field
for interactive selection, preserving `#ff0000` when “Promoter” is clicked.
General expression projections would widen the selection contract and remain a
separate decision if direct binding is required. Update the BED and BigBed docs
and release note. Keep the issue open until its interaction scope is settled.

## Integration gate

Run focused Vitest suites with the agent reporter, Core type checks, lint,
schema and example validation. Smoke-test the live docs example and BED legend
interaction in a browser. Review the shared scale, selection and expression
boundaries before merging. No data migration is needed.
