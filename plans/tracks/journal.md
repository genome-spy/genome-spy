# Tracks journal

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
- The reader does not inspect AutoSQL. Track type, column count and inherited
  display settings are the only hints. The [BigBed plan](intervals-bigbed-plan.md)
  addresses the resulting ambiguity.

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
  declared 1,683 entries as `bigBed 9+`. The prototype passes `9+` to
  `Number`, losing the count. Its CTA preset also warns about ignored item RGB.
- Counting returned settings with a nonempty value other than `off` found
  `itemRgb` on 8,264 entries across 29 hubs and `labelFields` on 3,860 across
  four. The response can omit inherited settings. Neither count establishes
  the fields actually present in a file.
- Nine hubs declared 552 BED12 entries. The
  [Cotney Lab craniofacial hub](https://cotneyhub.research.chop.edu/hubs/CRANIOFACIAL_HUB/Craniofacial_Data_Hub.txt)
  alone had 462. Sampling its `bigBed 12 +` entries showed gapped peaks in
  both the mark and sample hierarchies. GENCODE also declares BED12. Adopt
  generic blocks and reserve transcript semantics for an explicit choice.
