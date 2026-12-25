# Intervals and BigBed compatibility

A BED12 record can describe a transcript, a gapped peak or a peptide. The
first question is which bases belong to the feature. Biology determines
what the blocks mean, how to label them and whether to emphasize a subrange.
Keep these decisions independent of lane layout.

**Proposed release scope.** Get the geometry, identity and colors of ordinary
intervals right, including BED12 blocks. Keep direct calls small and the
optional hub adapter explicit about losses. Aim eventually to account for
every UCSC item-track setting, including the ones that belong to a browser.
Use the [UCSC trackDb reference](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html),
[BED specification](https://genome.ucsc.edu/FAQ/FAQformat.html#format1) and
[BigBed guide](https://genome.ucsc.edu/goldenPath/help/bigBed.html) as the
compatibility checklist. Compare outcomes on real loci. Preserve GenomeSpy
themes, legibility and inspectable specs.

## What to build on

- [`bedIntervals()`](../../packages/tracks/src/bedIntervals.js) works with BED3,
  packed or squished lanes, a dense row, labels, arrows, color encodings,
  tooltips and optional narrowPeak summits. [`genes()`](../../packages/tracks/src/genes.js)
  handles directed introns, exon blocks and a coding range. Today only the
  latter renders blocks. Preserve the existing direct-call defaults.
- [Shared layout](../../packages/tracks/src/bigBed.js) owns window limits,
  zoom hints, scrolling, text measurement and pileup. Core owns source
  lifetime, transforms, scales, picking and drawing. Keep track types and
  UCSC settings outside Core. A generator must still work without any hub code.
- [`loadHub()`](../../packages/tracks/src/ucsc.js) resolves ancestry and
  [`trackPreset()`](../../packages/tracks/src/ucscTrack.js) translates settings.
  Today every plain BigBed becomes a span, including BED12. The adapter ignores
  item RGB and checks a literal `filter` key while many UCSC filters are
  named `filter.<field>`.
- The [survey](journal.md#public-hg38-hub-survey) measures the reach of each
  setting. It cannot establish the binary schema or whether a file is usable.
  Use the [embed example](../../packages/embed-examples/src/signalTracks/hubPicker.js)
  as a consumer. A future browser owns navigation, control state and sessions.

## Authoring target

Sketches below show the intended size of a call. `blocks` and `thick` are
proposals. Keep the existing color and tooltip vocabulary. Try these against
hand-authored ideal views before freezing option names.

```js
// BED3 stays cheap. No labels, strand, scores or header probe required.
bedIntervals({ url: regions, layout: "dense" });

// A peak occupies one lane. Its disjoint blocks show where signal was called.
bedIntervals({ url: gappedPeaks, blocks: true, label: "name" });

// Emphasize a subrange without inferring an open reading frame.
bedIntervals({ url: features, blocks: true, thick: true, strand: true });

// A known column already works through the ordinary color channel.
bedIntervals({
    url: annotations,
    color: { expr: "bedColor(datum.reserved)", scale: null },
});
```

The name `bedIntervals()` describes BED record semantics. The current input
is an indexed BigBed file. A future plain BED input could use the same
options. GFF3 needs separate handling for coordinates, attributes and
parent-child relationships. Share drawing and packing helpers where useful.

Treat blocks and thickness as independent options, so BED8 can emphasize a
subrange without block arrays.
Allow a field mapping where actual schemas require it, starting with
`blockStarts` versus `chromStarts`. Keep `genes()` as the opinionated
transcript display with its own roles, tooltip and noncoding convention.
Share geometry helpers only where the resulting specs stay as legible as the
hand-authored examples. Avoid separate gappedPeak, narrowPeak and cCRE APIs.

## Resolve fields before generation

1. **Explicit call.** The author's field choices and display options are
   authoritative. A direct `bedIntervals({ url })` continues to assume only
   coordinates. Generators stay synchronous, deterministic and JSON-safe.
2. **Catalogue.** Keep discovery metadata-only even for thousands of entries.
   Parse the effective type after resolving parents and views. Distinguish
   bare `bigBed`, a count from 3 to 12, optional `+` or `.` and compact
   variants such as `9+`. Preserve the marker because UCSC uses it for
   configurability. Reject malformed counts, including trailing junk.
   A BED6+ with six extra fields is still BED6+.
   Retain the inherited settings needed for later resolution, including
   the distinction between absent `itemRgb` and explicit `off`.
3. **Selected file.** [`inspectBigBed()`](../../packages/tracks/src/inspectBigBed.js)
   accepts a URL and optional abort signal. The picker uses it before
   inferring transcript blocks, summits, labels or strand colors, even
   for an explicit hub count. A [declared BED12 file](journal.md#bigbed-schema-discovery) had
   only nine fields. Check the file type and return plain facts from the
   header, including `definedFieldCount`, `fieldCount` and ordered AutoSQL
   names, types and array sizes. Represent missing AutoSQL explicitly.
   Never infer standard fields from the total width, a file suffix or the
   first visible row. An empty locus must yield the same spec.
4. **Resolved preset.** [`resolveBigBed()`](../../packages/tracks/src/ucscTrack.js)
   reapplies inherited defaults against the schema. Authors can then
   override the resolved options before calling a generator. Preserve
   field choices in the serializable preset. Compare direct generation with
   generation from the same resolved hub options. Keep file inspection out
   of playback, panning, cataloguing and exported JSON.

The [Core reader](../../packages/core/src/data/sources/lazy/bigBedWindow.js)
already opens a header but returns an empty public header. The
[source](../../packages/core/src/data/sources/lazy/bigBedSource.js) publishes
window statistics. Neither supplies a schema to a generator before insertion.
The [experiment](journal.md#bigbed-schema-discovery) found partial reuse
through browser caching. Start with the public BBI reader in tracks. Avoid
a second decoder, global file cache or new Core API. If latency matters,
try a bounded initial range or request a public main-header read upstream.

Verify field names **as delivered** by the fast scalar path and the BED parser
for arrays or absent AutoSQL. Include [placeholder handling](../../packages/core/src/data/formats/bedFields.js),
numeric and symbolic strands, and RGB declared as an integer. Test both
RGB triples and nonzero packed integers before enabling automatic item
colors. The latter currently fail in `bedColor()`. Preserve typed
numeric columns and the existing integer fast path. Keep eager BED and
indexed BigBed aligned where they expose the same fields. A future alternate
input can reuse the geometry without expanding the initial URL contract.

### From a confirmed schema to a hub preset

Start with the following defaults. The standard fields are cumulative.
A custom AutoSQL field only gains a role through an explicit mapping.

| Standard fields | What the adapter can infer |
| --- | --- |
| BED3 | Draw the span. Leave labels, strand and item colors unset. |
| BED4–5 | Offer `name` in pack and expose `score` when present. A score alone does not request shading. |
| BED6–7 | Strand enables direction and strand colors. A lone `thickStart` cannot define a range. |
| BED8 | Enable thick and thin segments within one span. Treat an empty emphasis range as a whole generic feature. |
| BED9–11 | Resolve color as described below. Keep block metadata available but require both arrays for geometry. |
| BED12 | Render blocks by default. Keep the parent span for packing. Honor a valid thick range without assuming a gene. |
| BED N+ | Preserve custom fields for labels, colors, filtering and tooltips. Apply only the standard roles justified by N. |

Specialized types take precedence over this table. Preserve the existing
`bigGenePred` and `bigNarrowPeak` paths. Check the [gappedPeak convention](https://genome.ucsc.edu/FAQ/FAQformat.html#format14)
with a BED12+3 fixture whose thick fields are zero. A plain BED12 with no
declared biological role stays a blocked interval. An author can choose
`genes()` explicitly for transcript data.

### Compatibility and failure behavior

| Situation | Proposed behavior |
| --- | --- |
| Missing optional field or ambiguous role | Omit that encoding and explain the omission. Bare BigBed can always request coordinate-only rendering if coordinates are valid. |
| Incompatible required geometry, malformed declaration or unsupported specialized type | Keep the entry discoverable with a reason. Offer an explicit span-only approximation where meaningful. Never silently fill known gaps. |
| Unsupported active record filter | Explain which condition would be lost before insertion. Require an explicit unfiltered choice. An available control with no active restriction does not block insertion. |
| Missing value in an existing field | Preserve the feature. Omit a missing label and its gap, keep zero scores, use neutral strand for unknown and skip invalid summit markers only. |
| Network, range, schema or decoding failure | Surface the affected file and cause. Distinguish pending, failed, empty and zoom-limited views. Switching catalogues must leave inserted tracks alone. |

Retain the existing preset/warnings or reason contract where possible.
Keep warnings visible to programmatic consumers and in the example. Separate
unsupported display choices from controls a browser has yet to expose.
Never inject hub strings into expressions, HTML or script. Validate field
references and literal values, and use safe field access or quoted constants
in generated expressions. Test malicious labels, field names and URLs.

## Drawing an item

1. Work in zero-based half-open coordinates. Anchor both ends at base
   boundaries. Test one-base, touching and chromosome-edge intervals.
   Decide how to display zero-length insertion sites with an explicit
   boundary marker after checking that the reader retrieves them.
2. Apply record filters once, construct the final label and measure it with
   the same `track-label` style used for rendering. Assign one lane per
   original record over its full span, including any external label. Maintain
   the existing debounced projection during zoom. Squish skips text work.
   Dense skips lane assignment and sorting. Preserve the BED3 fast path.
3. Fork the block layer **after** lane assignment. Pair relative starts and
   sizes by index, add `chromStart` once and retain the original fields for
   picking. Check count agreement, positive sizes, bounds, order and overlap.
   Verify that the first offset is zero and the last block ends at `chromEnd`.
   Report invalid geometry instead of truncating mismatched arrays. Test
   reverse strands without reversing genomic positions.
4. Paint exactly the blocks. Draw a thin connector across gaps only when the
   presentation calls for it. Keep direction independent of color and avoid
   transcript arrows for unstranded peaks. For an emphasized range, split
   each block at the clamped boundaries and emit only positive-length
   pieces. Test absent, empty and out-of-block ranges. Keep gappedPeak
   placeholders from creating fictitious coding regions.
5. Keep labels and summit ticks on the original relation. Draw at most one
   of each per record. A hit on any block identifies the parent record,
   even when names repeat. A gap without a connector has no feature to pick.
   Preserve one color scale and one legend across segments. Disabled options
   should leave no unused transforms, fields or layers.

### Color and label rules

- Resolve settings through the hierarchy before applying defaults. With a
  confirmed BED9+ RGB field, explicit `itemRgb on` enables file colors even
  with `color`. Explicit `off` disables them. If `itemRgb` is absent,
  UCSC uses the file colors unless a fixed color is set. Verify conflicting
  strand, score and RGB modes against UCSC examples and warn on ambiguity.
  Keep explicit caller encodings authoritative.
- Map the confirmed ninth field, often `reserved` or `itemRgb`, through
  [`bedColor()`](../../packages/core/src/data/formats/bedColor.js) and
  `scale: null`. Test black (`0`), valid triples, missing values with a
  defined fallback and invalid colors. BED6 with `itemRgb on` must not
  read column nine. Retain strand coloring on refTSS. Raw colors supply
  no category names. Keep named classes, legend titles and explicit domains
  in ordinary nominal scales. [#912](https://github.com/genome-spy/genome-spy/issues/912)
  is optional.
- Distinguish available `labelFields` from `defaultLabelFields`. Respect
  `none`, the first eligible field as the default and `labelSeparator`
  (default slash). Omit absent parts without stray separators. Use one
  computed string for display and measurement. Never use a label as identity.

## UCSC compatibility beyond the first release

Maintain a setting-by-setting checklist against the [item track settings](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html#bigBed)
and common settings. This table describes the target behavior. For each
family, keep one representative trackDb stanza, expected behavior, owning
layer and known differences. Check inherited and explicit-off cases.
Use UCSC's live rendering as a reference at matching coordinates, width and
visibility. Compare feature membership, positions, color meaning and labels
before comparing pixels.

| Family | Target and owner |
| --- | --- |
| Visibility | The host handles hide/show, defaults, ordering, `canPack` and `onlyVisibility`. Keep dense, squish and pack. Report today's full-to-pack approximation. Later offer full as one row per item, with scrolling, for explicit requests. |
| Geometry | Add `thickDrawItem` minimum pixel width, strand and exon arrows, dense arrows and optional merging of features that span the window. Keep true coordinates for labels and picking. |
| Labels and details | Try `labelOnFeature` with a fit test, contrast and fallback. Support `darkerLabels`, item and score names, exon/intron numbering, `mouseOver` templates and `mouseOverField`. Keep link identifiers distinct from display text. |
| Colors | Honor `colorFields` alternatives, `spectrum` and legacy `useScore`, score limits and `minGrayLevel`. Check the hub and custom-track defaults separately. Keep score shading independent of filtering. |
| Filtering | Support score thresholds, range limits and `noScoreFilter`, then field-specific numeric, text, wildcard, list and legacy `filterBy` conditions. Distinguish menu choices, defaults and active predicates. Test AND/OR and missing values. Expose safe control descriptions to the host. |
| Highlights | Preserve all rows and lanes. Apply the corresponding highlight predicates, priorities and color to a separate visual emphasis. Verify combined matches. Defer arbitrary regular expressions until evaluation can be bounded. |
| Scale and density | Distinguish `maxWindowToDraw`, `maxWindowCoverage`, `maxItems` and `denseCoverage`. Keep item detail, maximum depth per pixel, and a zoom hint as separate outcomes. Check top scorers and explicit limits. |
| Feature navigation | The browser handles `denseClick`, next/previous item or exon, chromosome restrictions, and feature lookup via `searchIndex` and `searchTrix`. Hub catalogue filtering operates on track metadata. |
| External details | Preserve metadata, fields to hide or split, field-specific links, extra tables, images and downloads for the host. Resolve relative resources against their declaring file. A browser can implement safe equivalents for scripted details and embedded pages under its own policy. |
| Specialized displays | Treat decorators as a second indexed source with matching, glyphs and zoom limits. Evaluate positional heatmaps, dot-bracket structure, sequence or codon coloring, and assembly-specific displays as separate compositions. |
| Other BigBed schemas | Extend `genes()` for bigGenePred and peak filtering for bigNarrowPeak. Keep bigInteract, bigBarChart, bigLolly, bigRmsk and alignment formats separate when their geometry or navigation differs. See the [track roadmap](tracks-plan.md#5-extend-coverage-where-real-examples-justify-it). |

For wide windows, investigate whether the BBI reader exposes the summaries
needed for maximum depth. A viewport count must exclude prefetched records.
A post-load count cannot protect against an oversized fetch. Keep the
existing inclusive window and zoom hint until a bounded summary path works.
Never imply that an unfiltered summary represents filtered rows. Summary
pixels have no individual tooltip. Avoid downloading an entire chromosome
or sorting every feature during continuous zoom.

## Delivery

The first two milestones are proposed for release. Each later milestone can
ship separately. Keep changes to Core independent and require a second
consumer or a concrete reader limitation before widening its API.

### 1. Resolve fields and render colors

The inspector and preset resolver now cover declared and bare BigBed,
standard labels, strand colors and the existing specialized generators.
Generic BED12 still uses spans with a warning. Item colors, custom label
settings and filter diagnostics remain open.

- Update [hub translation](../../packages/tracks/src/ucscTrack.js) and its
  [tests](../../packages/tracks/src/ucsc.test.js). Cover inherited type and
  colors across includes, bare BED, compact counts, BED6+ extras, BED9 color
  and incompatible declarations. Report ignored active filters and lossy
  layout choices. Test resolution independently of network access.
- Compare refTSS, CTA and a local BED9+ fixture through hub and direct calls.
  Confirm no data file opens during discovery. Document manual field
  selection, color precedence and unsupported settings in the tracks guide.
- Tentative commit `feat(tracks): resolve BigBed fields and item colors`

### 2. Render blocks and emphasized ranges

- Hand-author a gapped peak and a BED8 example. Extend the interval generator
  and reuse the proven parts of gene geometry. Preserve each transcript's
  lane, thin UTRs, semantic styles and the existing summit convention.
- Extend [headless SVG coverage](../../packages/tracks/src/bigBedTracks.test.js)
  for a gap, reverse strand, repeated names, clipping, adjacent blocks,
  subpixel ranges and one label per item. Include a real small indexed file
  through Core because the existing SVG helper substitutes decoded rows.
  Exercise both scalar and array decoding. Check picking in the embed.
- Add a runnable example and explain the choice between generic blocks and
  genes. Existing direct calls need no migration. Document the changed hub
  rendering for verified BED12 records.
- Tentative commit `feat(tracks): display BED blocks and thick ranges`

### 3. Match labels, scores and feature selection

- Translate multi-field labels, score shading, filters and highlights in
  small groups. Verify filtering before pileup and highlighting without
  repacking on colocated records. Compare label widths after a style change.
  Show controls in the example and document what survives JSON export.
- Tentative commit `feat(tracks): apply BigBed labels and score settings`

### 4. Add overviews and specialized displays

- Prototype density on a highly populated track. Measure requests, decoded
  rows and pan/zoom behavior. Verify the transition back to individual hits.
  Document the summary statistic and limits. Pick the next specialized
  display from the checklist only with a real track and expected output.
- Tentative commit `feat(tracks): show BigBed coverage at broad scales`

### Integration check

Use small offline fixtures for regression tests. Keep live hosts out of CI.
At the same locus compare a UCSC reference, a direct URL and a hub preset.
In the mixed editor, combine two scoped copies, GENCODE, cCREs and signal.
Change layout and label size, scroll, pan, zoom across the exact limit,
remove one copy during loading and restore the stack. Check light and dark
themes, narrow and wide layouts, the shared axis, legend and hover identity.
Export JSON and reopen it in Playground without the tracks package. Inspect
both the rendered view and the expanded spec. Record any deliberate visual
differences with the example.

Open questions for the first two milestones are the smallest field mapping
that covers real AutoSQL variants, how to handle packed item colors, and
whether malformed block arrays can be diagnosed precisely with existing
transforms. Resolve each against a fixture before adding public options.
