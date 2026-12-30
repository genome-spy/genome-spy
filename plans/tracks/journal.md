# Tracks journal

## Figure theme

`figureTracksTheme` uses Core's existing margin titles and aligned separators.
It targets light figures. The editor adapts the title colors to dark mode.
The [margin titles example](../../examples/docs/grammar/title/margin-titles.json)
provided the comparison data and design. With the new style names, the
browser rendering differed only at the two signal baselines where the
generator clips its bars. Keep clipping for fixed domains.

The shared axis disappeared whenever an interval track joined the stack.
The interval generator had suppressed the whole axis to hide a field name.
It now suppresses just the title. The mixed SVG regression includes both
intervals and a signal, and verifies the title column and full-width rule.

The generators own the category-to-color mappings and the calculations for
packed lanes. Existing Core configuration covers the rest. The editor keeps
unedited signal dimensions and colors in the exported configuration.
Verified all three presets in Chromium, including the 11-track export,
editing a signal height and label size, and switching to dark mode.

## Scoped package defaults

Tracks uses [scoped configuration](https://github.com/genome-spy/genome-spy/pull/1111),
[named styles](https://github.com/genome-spy/genome-spy/pull/1112) and
[concat defaults](https://github.com/genome-spy/genome-spy/pull/1113) from
`master`. Rebasing onto `78f18e729` removed the two local concat commits. See
the [review record](https://github.com/genome-spy/genome-spy/blob/94d4ad9d97a3f88f1e9f43d3ac28909e5b4ef582/plans/scoped-config/scoped-config-plan.md) for precedence and remaining v2.0 questions.

The package exports ordinary configuration objects. The stack sets
`config: [tracksTheme, gridTracksTheme, overrides]` and the editor exports
those same objects with the current values. The previous registry experiment
was dropped. Preset names remain ordinary styles. No changes were needed in
the generators after the earlier switch to role names.

- All seven generated examples validated against the combined schema. The
  docs build, lint, Core, Tracks and embed example type checks, release
  checks and 54 focused tests passed. The mixed SVG case applies the grid to
  the nested stack and leaves a neighboring quantitative chart independent.
- In Chromium, tested Tracks and Tracks + Grid, switched to dark mode,
  changed gene color and label size to 13 px and inserted a second translation
  track. Both 12-track exports passed schema validation and reopened using
  Core alone. Both produced SVG without export warnings. The dev server
  logged one ResizeObserver notification with two embeds in a single page.
  Reopening each export in its own page completed cleanly.

## Adopting the Core grammar changes

Compared the generated views from `9f7dbafdd` with the revised generators
on Core `22ffc71b5`. Rendered the documentation examples in Chromium at a
920 px canvas width with the same data, domain and theme.

- Folding the two readings after the lookup halved the translation mark
  layers from four to two. Project only the fields needed downstream when
  expanding the rows. No runtime speedup was measured.
- The sequence example reproduced the original image exactly after moving
  the 65° arrowhead setting to the host style. Standalone translation now
  inherits the built-in notched arrow geometry. Toggling the six frames
  changed the canvas height from 172 to 60 px and back.
- Switching summits from rules to ticks initially halved their width.
  Changing the example style from `size` to `thickness` restored 2 px.
  Eight pixels differed at the ends of the two ticks. The SVG regression
  checks summit width, position and lane coverage across all layouts.
- Keep the inherited sequence input as raw chunks for now. The two views
  share a reader and expand bases independently. Requiring prepared rows
  would change the contract for hosts that insert just one of the views.

## Zoom thresholds

The proposed [span metric](https://github.com/genome-spy/genome-spy/issues/944)
would have duplicated a decision the BigBed layout already makes. Reuse
`showDetail` for both layers and transition only their opacity. In Chromium,
the cCRE example with a 30 kb limit showed detail at 30,000 bases and the
hint at 30,001 bases in both wide and narrow containers.

[PR #939](https://github.com/genome-spy/genome-spy/pull/939) fixed the
readiness wait that could hang during a fade. After rebasing onto that fix,
zooming from 17,001 to 61,001 bases resolved the first wait in about 320 ms
without another interaction. The later wait returned immediately.

## Mixed genome browser stack

The embed combines the existing scale bar and cytoband specs with all five
generators on a single hg38 axis. The scale bar keeps its own inline datum
and inherits the shared scale, so it needs no reference data. The chromosome
shortcut shows the bands, and the two K562 summits line up with the signal
at the CTCF bookmark.
At HBB, the reverse-strand methionine aligns with the coding boundary.

- In Chromium the two reference tracks shared one FASTA index request and one
  range request. Giving each the same URL separately made both requests twice.
  The shared reader belongs to the stack. Removing both views before jumping
  to HBB still triggered a read. A Core-only reproduction showed the same
  request with both consumers hidden or even with only an unrelated inline
  view from the start. The domain listener checks the visible parent.
  [#996](https://github.com/genome-spy/genome-spy/issues/996) tracks this.
  Omit unused FASTA data from exports.
- After removing every track, adding translation first and then bases restored
  both at the same locus. Hiding translation removed only its SVG labels.
  Saving, restoring and re-embedding a stack with a hidden reference copy
  and two translations preserved 48 base labels and both sets of amino acids.
  The exported JSON validated against the current Core schema.

## UCSC track hubs

The earlier `packages/tracks` branch at `95f6e96ec` packaged a curated
catalogue and reviewed URL profiles. Keep its distinction between metadata
and rendering. Read the actual declarations for this experiment.

- GMOD 2.2.0 handles hub, genome and track stanzas. Collect includes before
  it drops those lines and resolve ancestry after all files have loaded.
  Its built-in settings merge follows `parent` alone. refTSS also uses
  `superTrack sources dense` on children.
- In Chromium the [refTSS hub](https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt)
  listed 20 hg38 tracks. At the β-globin bookmark, refTSS4.1 and a direct URL
  produced 42 SVG intervals with identical positions and widths. The strand
  colors were red and blue. No BED9 color column was assumed for this BED6 file.
- The [ENCODE DNA hub](https://storage.googleapis.com/gcp.wenglab.org/hubs/dna20/hub.txt)
  starts its hg38 trackDb with a bare assembly identifier and uses `view` on
  both parent and data rows. Its metadata yielded 10,263 bigWig and 11,436
  bigBed entries. Those 21,699 entries had 6,301 short labels and 8,981
  distinct data URLs. For example, searching for `HCT116 H3K27ac` and
  choosing bigBed left six entries for two files. File ENCFF083XMT returned
  HTTP 405 for Chromium's initial range request. Keep the hub useful for
  testing discovery without relying on it for the rendering examples.
- Following [JBrowse's track selector](https://github.com/GMOD/jbrowse-components/blob/main/website/docs/user_guides/basic_usage.md#filtering-tracks),
  the example counts the remaining choices after each filter. It indexes
  searchable text once and renders the first 50 matches. Subgroup labels
  come from the declaring composite. The raw assignment is available as
  `subgroups[tag].value`. A standalone `getTrack(hub, id)` works on a
  JSON round trip and keeps selector state out of the tracks package.
- In Chromium the [VISION footprints hub](https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hub.txt)
  narrowed from 268 entries to 21 for K562 and three at FDR.05. Copied the
  lookup for `h.K562-DS52908_Footprints_fdr0.05` and added its bigBed.
  The [MethBase hub](https://hgdownload.soe.ucsc.edu/hubs/methbase/v1/hub.txt)
  yielded 2,497 entries. K562 and methylation level selected one bigWig.
  Both files served range requests and both tracks survived switching to
  refTSS. Short labels alone remain ambiguous in the inserted stack.
- A single-file test hub in Chromium loaded the docs' K562 signal and peaks
  and GENCODE annotations. The inserted peak track matched the two existing
  summits. Unsupported BAM stayed listed with its Add button disabled.
- The initial reader used only track type, column count and inherited
  display settings. [Selected-file inspection](#resolving-selected-bigbed-tracks)
  now checks those hints against the file.

## Public hg38 hub survey

On 2026-12-25, selected the 69 entries listing hg38 from UCSC's
[public hub directory](https://api.genome.ucsc.edu/list/publicHubs). Queried
[`/list/tracks`](https://genome.ucsc.edu/goldenPath/help/api.html) once per
hub with its `hubUrl`, `genome=hg38` and `trackLeavesOnly=1`. Counted each
returned hg38 entry by the first word of `type`, and each hub once per type.
62 catalogues returned 239,318 entries. Seven timed out or failed. Counts
include repeated files and omit containers. File access and rendering were
outside the survey. Large ENCODE and Roadmap catalogues dominate the totals.

| Type | Entries | Hubs |
| --- | ---: | ---: |
| bigWig | 164,933 | 26 |
| bigBed | 74,345 | 54 |
| bigGenePred | 3 | 2 |
| bigInteract | 11 | 4 |
| bam | 10 | 2 |
| bigBarChart | 6 | 3 |
| bigRmsk | 6 | 1 |
| bigLolly | 1 | 1 |
| hic | 3 | 2 |

- 60,364 BigBed entries omitted a standard field count. The
  [ENCODE integrative hub](https://storage.googleapis.com/gcp.wenglab.org/hubs/integrative52/hub.txt)
  declared 1,683 entries as `bigBed 9+`. The initial prototype lost
  the count when parsing `9+`. Compact counts now work. The [color check](#bigbed-item-colors)
  covers the CTA preset.
- Counting returned settings with a nonempty value other than `off` found
  `itemRgb` on 8,264 entries across 29 hubs and `labelFields` on 3,860 across
  four. The response can omit inherited settings. Neither count establishes
  the fields actually present in a file.
- Nine hubs declared 552 BED12 entries. The
  [Cotney Lab craniofacial hub](https://cotneyhub.research.chop.edu/hubs/CRANIOFACIAL_HUB/Craniofacial_Data_Hub.txt)
  alone had 462. Some entries mention gapped peaks in both the mark and
  sample hierarchies. These counts describe declarations. The file check
  below found a counterexample.

## BigBed schema discovery

Opened nine hg38 files with `@gmod/bbi` 9.3.3 and compared their headers
with the fields decoded by the [Core reader](../../packages/core/src/data/sources/lazy/bigBedWindow.js).
The two counts are `definedFieldCount` (standard BED columns) and `fieldCount`
(total). Reads and payload bytes count all requested ranges for one fresh
`getHeader()` in Node, including overlap, before reading any features.

| File | Standard / total | Reads | Bytes | Observation |
| --- | ---: | ---: | ---: | --- |
| MethBase Human_IDHMut.pmd | 6 / 6 | 4 | 2,348 | Bare `bigBed`, no AutoSQL |
| refTSS 4.1 | 6 / 6 | 4 | 2,848 | Named standard fields |
| ENCODE integrative CTA | 9 / 11 | 4 | 2,348 | `bigBed 9+`, extras `ccre` and `classification` |
| [Combined cCREs](https://data.genomespy.app/sample-data/encodeCcreCombined.hg38.bb) | 9 / 15 | 4 | 2,348 | Same standard columns as CTA, different extras |
| ENCODE ENCFF651WYF | 6 / 10 | 4 | 3,152 | `peak` in column ten |
| [GENCODE v49](https://hgdownload.soe.ucsc.edu/gbdb/hg38/gencode/gencodeV49.bb) | 12 / 27 | 11 | 22,509 | `blockSizes` and `chromStarts` arrays |
| Cotney CS13-12383 H2A.Z | 9 / 9 | 4 | 2,736 | Declared `bigBed 12 +` |
| Cotney CS13-12383 DNase | 9 / 9 | 4 | 2,997 | Declared `bigBed 6 +` |
| Cotney enhancer interactions | 5 / 18 | 5 | 6,335 | Two named anchors, no BED12 blocks |

- Checked raw records on chr1 in [0, 2500000) for the Cotney
  [gappedPeak](https://cotneyhub.research.chop.edu/hubs/CRANIOFACIAL_HUB/hg38/impute_CS13-12383_H2A.Z_peaks.gappedPeak.bigBed)
  and [narrowPeak](https://cotneyhub.research.chop.edu/hubs/CRANIOFACIAL_HUB/hg38/impute_CS13-12383_DNase_peaks.narrowPeak.bigBed)
  files. All 90 and 363 records respectively had nine fields, matching
  both headers. Neither had blocks or a summit. Use a separate verified
  BED12+3 fixture for gapped peaks.
- `@gmod/bed` 2.3.1 supplies default BED12 metadata for empty AutoSQL.
  Record absence explicitly. In a synthetic BED9 row without AutoSQL, Core
  exposed the ninth field as `field8`. Both cCRE files and GENCODE declare
  `uint reserved`. The cCRE rows contained RGB triples, while a GENCODE row
  contained `16646144`, which [bedColor](../../packages/core/src/data/formats/bedColor.js)
  originally rejected. A field type alone cannot decide color handling.
- [BBI](https://github.com/GMOD/bbi-js/blob/main/src/bbi.ts) also loads
  the chromosome index. Repeating the call on one reader reused its header.
  In Chromium, inspected each file once, then inserted two scoped copies
  through the embed API at chr11:5222000–5239000 with caching enabled.
  Each insertion repeated the header ranges. DevTools recorded nonzero
  transfer sizes for zero of four cCRE ranges and five of eleven GENCODE
  ranges per insertion. Cache reuse depends on the browser and host.
- A temporary file handle served reads contained in an initial 4 KiB
  range from memory and forwarded the rest. The counts matched for all
  nine files. Eight needed one request each and GENCODE needed seven
  (20,476 bytes). This trades some extra bytes on small headers for
  fewer round trips. Reject ignored range requests before buffering a
  full response. Keep this optimization separate from field resolution.

## Resolving selected BigBed tracks

The picker uses [`inspectBigBed()`](../../packages/tracks/src/inspectBigBed.js)
only on Add. All nine files above returned matching counts. Reuse the
resolved options within the catalogue and leave file handles to Core.
The same [translation](../../packages/tracks/src/ucscTrack.js) produces
both a provisional preset from the declaration and a checked one from the
header. Keep the inherited settings because the provisional strand
encoding can obscure a fixed color needed when strand is missing.

In Chromium, loading refTSS made no data request before selection. A local
hub fixture declared the same BED6 file as BED12 and as bigGenePred. The
first showed a warning and exported two copies with name labels. The second
stayed uninserted. An ignored range response allowed retry. Switching hubs
canceled a pending inspection. The picker still draws generic BED12 as a
span and reports that approximation.

## BigBed item colors

Checked [UCSC's precedence rules](https://genome.ucsc.edu/goldenPath/help/trackDb/trackDbHub.html#itemRgb)
against the integrative hub's CTA track (`itemRgb On`) and a fixture with
both item and fixed colors. The adapter accepts either capitalization and
resolves the ninth column only when the header and AutoSQL agree. When
both strand and file colors are requested, explicit item colors win with a
warning. An explicit caller encoding still replaces the preset color.

At chr11:5222000–5239000 the Core reader and generated color expression
produced the same five colors for nine rows each from CTA and the combined
cCRE file. The 15 GENCODE rows produced four colors, including `#fe0000`
from `16646144`. The conversion belongs in the existing Core expression.
It also works for eager BED text and leaves both BigBed decoders intact.

Chromium inserted CTA and refTSS. A local hub pointed at the combined cCRE
file and GENCODE. Both exported views retained the color expression.
With `filter.score 450`, the picker required an explicit unfiltered choice.
The reader recognizes common numeric, text and categorical defaults. It
does not evaluate predicates or reproduce all trackDb settings.

## BED12 blocks and thick ranges

The [flatten transform](../../packages/core/src/data/columnar/transforms/flatten.js)
uses the first array's length, so malformed records can lose an unmatched
size. We tried a Core expression to check each record before expansion.
[UCSC's converter](https://github.com/ucscGenomeBrowser/kent/blob/master/src/lib/basicBed.c#L1624-L1698)
already checks both lengths against `blockCount` and can allow a one-base
overlap that the prototype rejected. We found no length mismatches in
13,732 GENCODE v49 records from the first 10 Mb of chr1, chr11, chr19 and
chrX. This sample covers one file. We kept the hub schema checks and
removed the per-record validator. Ordinary `flatten` and two formulas
suffice for both generators and avoid an intermediate array of starts.

The [indexed example](../../examples/docs/tracks/blocks.js) exercises
the scalar BED8 reader and BED12+3 array reader. In Chromium, hovering
over individual blocks showed the parent and hovering in an empty gap
showed no tooltip. For arrows, use the mark's band-relative size to
thin the flanks. Moving the endpoints vertically can tilt the arrow.
Only the outer piece at the strand tip gets an arrowhead.

At chr11:5222000–5239000, the embed example displayed GENCODE v49
as both transcripts and ordinary BED12 intervals through a test hub.
The blocks aligned. Generic intervals retained the file colors and
left intron gaps empty. Explicit transcript rendering retained strand
connectors and thin noncoding exons. The hub requires AutoSQL to verify
block arrays. A direct call can select the offsets field explicitly.

## Gene preset and BED12 connectors

The first prototype used `thick: "coding"` to select transcript behavior.
That made a thickness option change sorting, names and styles. Instead,
both generators call the same interval builder. Only the private preset
selects semantic names, styles, axis defaults, sort key and the treatment
of an empty range. Public `bedIntervals()` accepts a plain or directional
connector. Gapped peaks retain the default of no connector.

Compared with `bbc101ca8`, the gene module went from 140 to 62 lines.
The four production files including the package entry point went from
663 to 654 lines. Sharing block rendering removed a second implementation
while adding connectors to the generic generator.

In Chrome, rendered the old and new specs at a 100 bp locus with two
blocks per record, forward and reverse coding transcripts and one
unstranded noncoding transcript. The canvas screenshots matched in both
pack and squish. The [comparison](../../examples/docs/tracks/compareBed.js)
uses a plain connector on GENCODE v49. Check HBQ1 near the two CTCF
summits and the overlapping HBA1 transcripts on the second bookmark.

## Multi-field labels

A field name keeps the common case short. A GenomeSpy expression also
supports punctuation, conditional text and a live parameter without adding
a field list or separator option to either generator. Explicit `null`
disables the default transcript label. Measurements and drawing read the
same computed field on the parent record. Sorting stays upstream, so a
label change cannot reorder tied intervals.

[UCSC's implementation](https://github.com/ucscGenomeBrowser/kent/blob/master/src/hg/lib/bigBedLabel.c#L53-L108)
uses `labelFields` order even when `defaultLabelFields` specifies the
selection in a different order. The adapter checks scalar fields after
inspection. With [compact()](https://github.com/genome-spy/genome-spy/pull/1016)
and [normalized BigBed placeholders](https://github.com/genome-spy/genome-spy/pull/1019),
`join(compact([...]), separator)` replaces the separator prefix and slice
workaround. Strand still needs a conversion because the two readers return
symbols and numeric codes respectively. Labels show `+` or `-` and omit
unknown strands without dropping zero scores.

In Chrome, switching among symbols, transcript IDs and both at the
α-globin locus issued no additional BigBed requests. The SVG test checks
that adding a transcript ID moves a neighbor to another lane.

### Theme composition

Plan review identified two paths outside normal config merging. Canvas color
fallback must consider only built-in themes so a custom layer preserves CSS
appearance. The editor must export the inline tracks config so JSON can travel
without the embedding host's theme names. Exercise both in verification.

The seven examples now embed `tracksTheme`. The sequence example layers
`"dark"` on top. In Chrome that theme initially limited the plot to 300 px
and left pale text on light base and codon fills. The shared `track` style
now fills the container. Sequence and translation labels use dark text over
their fixed light backgrounds. Signal, dense, sequence and translation heights
come from view styles. Unthemed specs use normal Core sizing. Packed heights
still depend on the visible lanes, hint state and scroll cap.

Verified JSON export in a fresh browser page without host registration after
changing signal height, resizing labels, zooming and inserting another
translation track. Separately, opening a second copy of the GC BigWig in an
export triggered a DataView RangeError in GMOD's chromosome tree reader.
A plain unthemed concat with the same four signal files triggered the error
when GC content appeared twice and opened concurrently. The four unique files
loaded cleanly. Investigate duplicate URL reads separately.

### Compact grid layout

Applying `igv-axis` through `axisY` failed when the editor added the ordinal
reading frames. Label flushing requires a continuous axis. The initial
`axisQuantitative` workaround also affected unrelated quantitative axes.
[Named style composition](https://github.com/genome-spy/genome-spy/issues/1087)
lets the grid theme replace just the `signal-axis` preset. The mixed SVG test
checks both axes of a neighboring plot and all six reading frames.

Core reads `config.concat` for spacing and separators. The built-in
`separator` style supplies the rule defaults so named styles can override
them. The grid theme draws foreground dividers in the same color as plot
borders. Switching themes reloads the editor. Verified the three-signal example
and the mixed editor in Chrome, including dark mode, inserting another
translation track and reopening the exported JSON without named themes.

### Hub title prototype

Keep label formatting in the example picker while testing the conventions of
the three hg38 hubs. Use the complete catalogue to distinguish otherwise
identical headings before filtering. Apply the result after BigBed inspection,
including in the copied preset. Search still uses the original metadata.
Chromium showed question marks for middle dots in the chart font. Commas and
parentheses render correctly.

The sampled refTSS, VISION and MethBase catalogues yielded 20, 268 and 2,497
distinct headings respectively. Distinct names do not establish distinct data.
The [VISION declarations](https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hg38/footprints_trackDb.ra)
reuse seven file URLs across 38 samples. The
[MethBase declarations](https://hgdownload.soe.ucsc.edu/hubs/methbase/v1/hg38/trackDb.txt)
also reuse files across studies. Flag a shared URL when headings differ.
Do not infer which sample a file represents from its label.

Checked the generic formatter on the ENCODE integrative and Cotney hubs.
Different browsing paths often lead to the same data. The generic heading
can still be very wide, especially when ENCODE repeats file accessions.
Avoid parsing these as universal naming conventions. Test more catalogues
before deciding whether any of this belongs in the Tracks API.

### Theme-controlled hub subtitles

Removed catalogue-wide disambiguation. Keep a short heading on the view and
the suggested subtitle, normalized fields and original catalogue labels in
the track's local `trackInfo` parameter. Only hub titles select the
`hub-track-title` style. Tracks and Grid use one line. Figure reads
`trackInfo.subtitle` and Core drops that line when the row is too short.
The editor still shows the subtitle for dense intervals, where e.g. different
footprint thresholds can have the same title.

Compared 16 hg38 tracks at chr19:12,706,500–12,814,500 in Chromium. Used
four refTSS, four VISION and eight MethBase entries, with different URLs.
Replayed the generated stack with the three theme configurations at 1058 px
and Figure at 550 px. A long mouse sample name initially pushed the
measurement out of view. MethBase now puts the measurement first. At 550 px
the title, gap, axis and outer padding take roughly half the view. Packed
RAMPAGE feature labels can clip at the plot boundaries independently of the
title. No Core changes were needed for the title experiment.

### Reusable hub descriptors and ENCODE

The picker uses the same named descriptors that authors can import from
`@genome-spy/tracks/hubs`. A button selects its descriptor directly. For a
pasted URL, try the requested URL first and then the resolved one. The
first match wins. Moving the original callbacks preserved all 2,785 labels
in the three hg38 samples. No Core changes were needed.

In [Integrative](https://storage.googleapis.com/gcp.wenglab.org/hubs/integrative52/hub.txt),
a signal label may list multiple accessions and repeat one. Its linked
BigWig identifies the actual file. Derived cCRE files list one or more
inputs. The formatter covered 2,520 signals and 1,682 cCRE rows, leaving
the cell-type-agnostic entry to the generic formatter. Among the 4,203
rows, no complete heading and subtitle pair referred to different file
URLs. Compact headings alone can still repeat. Long subtitles can be
clipped or hidden by a theme, so keep the identifiers in the picker.

#### Can ENCODE DNA and RNA share a formatter?

Yes, with a shared step that groups entries by exact file URL and small
assay-specific rules. Compared the hg38 catalogues from
[DNA](https://storage.googleapis.com/gcp.wenglab.org/hubs/dna20/hub.txt)
and [RNA](https://storage.googleapis.com/gcp.wenglab.org/hubs/rna22/hub.txt)
using `loadHub`. Counts include all browsing paths.

| Hub | Rows | File URLs | Files with an assay | Files with a data type | Files with two biosample labels |
| --- | ---: | ---: | ---: | ---: | ---: |
| DNA | 21,699 | 8,981 | 8,981 | 7,949 | 2,789 |
| RNA | 28,778 | 9,315 | 9,315 | 9,315 | 104 |

Each file had one ontology entry with an assay. Other paths supplied
`data_type` and sometimes `target`. Within each URL, all titles and
descriptions agreed, but biosamples could differ in detail, e.g. spleen
vs. spleen with age and sex. Use the short sample for the heading and keep
the ontology label for additional context. Preserve the file accession
even when the experiment ID is available. Multiple files can share an
experiment, sample, assay, strand and replicate.

For a future prototype, build a lookup once per catalogue and close over
it in a formatter. Keep this specific to these two hubs. DNA needs peak
and methylation context and a fallback for 1,032 files without data types.
RNA needs strand and replicate information. Neither preset ships yet.

Chromium loaded Integrative metadata, inspected the A549 cCRE BigBed and
exported all three input accessions. Some cCRE URLs use HTTP, which can
limit use from HTTPS pages. Requests for the first 64 bytes of the first
three BigWigs in each of the three ENCODE catalogues returned HTTP 405
from the local example in this environment. Verify signal access before
adding more ENCODE examples. Formatters leave data URLs untouched.

### Theme-selected heading text

Core resolves title content from an explicit declaration, its styles and
the title configuration. The same property lookup serves unabridged text
for search, export and tooltips. The standalone Core commit applied to a
temporary copy of `origin/master` at `be0f1f137` with the multiline title
changes. All 213 focused tests passed there.

A generated hub view keeps its compact heading in local `config.title.text`
so the spec still works without the Tracks theme. The theme can select
different wording with `hub-track-title.text`. The initial preset API copied
the compact string into `title`, so it could not distinguish a default
from an explicit override with the same wording.

Rebuilt the 16-track chr19 stack from the same catalogue IDs and inspected
BigBed headers in Chromium. Replayed serialized specs with Tracks, Grid,
Figure and Top titles at 550 and 1058 px. All 16 data sources loaded in each
run. SVG export showed 16 headings per stack, with all expanded titles fitting
above the plots and nine subtitles in Figure. Side headings still truncate
at 200 px. Include the VISION footprint threshold in the compact heading
because dense tracks have no room for a subtitle.

### Tracks after Core #1117

Rebased onto `8e2b9344c` and dropped the earlier Core title commit. The
separate packed RGB change in `bedColor()` is still on this branch.

UCSC presets now carry the short label in `trackInfo.compactTitle`.
`labelTracks()` returns `{ track, trackInfo, shared }`. Pass the formatted
`trackInfo` over the preset after any BigBed inspection. Generator `title`
and `subtitle` are always explicit, including a pinned compact title or
an empty string. The picker and copied JavaScript use the same metadata.
Checked the editor by adding refTSS4.1 and the CD19+ observed signal,
then inspecting the generated JSON.

Repeated the chr19 comparison in Chromium with the live catalogues and
file headers. All 16 sources loaded and SVG contained 16 headings in
each of the eight runs. Figure showed nine subtitles. The longest
MethBase label was shortened at the 200 px limit in all three side
layouts at both widths. Top titles fit all expanded headings. At
550 px, the plots started around x = 265 px with side titles and
x = 62 px with top titles. Grid used the least vertical space.

Explicit line breaks fit the long MethBase heading and study subtitle in
an 86 px Figure signal row. Keep this optional because a multiline heading
would not fit the 16–18 px dense rows. Core's `wrapText` transform acts on
data fields, while titles use parameters. No extra title API was needed.
