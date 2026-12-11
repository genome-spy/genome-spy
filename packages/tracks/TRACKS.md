# What the tracks show

This guide explains what the track colors, labels and values mean. Follow a
track's source link for the original records and units.
[Track Hub architecture](ARCHITECTURE.md).

## Regulatory and signal tracks

ENCODE3 elements are colored by registry class. Hover for the accession, full
class name and BED coordinates.

ENCODE4 elements use muted UCSC class colors. Hover for the accession, BED
coordinates and assay Z-scores. The registry reports the maximum score across
biosamples. Core collection tracks report scores for the selected biosample.
Missing scores appear as `Unavailable`. The hub example includes K562.

The gnomAD template colors each record by the site's annotated variant type with
a compact key and shows its allele change when the label fits. Positions with
more than one VCF record show one record-count label. Hover to see the reference
and alternate alleles, filter status, and allele frequencies in alternate allele
order. The VCF views use UCSC-style chromosome names and show detail at 10 kb or
closer. The hg38 liftovers of gnomAD v2.1.1 exomes and genomes reuse this
styling because their source files provide the same ALT-specific frequency and
variant-type fields.

The portable cohort VCF template shows ALT-order frequencies for sources that
declare a numeric INFO.AF with Number=A. Sequence Designer matches the reviewed
UCSC source and index paths before using it. Cohort values apply to the named
source, and a missing or misaligned list appears as unavailable. Other VCFs can
use the generic coordinates and allele template.

The Fiber-seq FIRE template colors peaks by FIRE score on a fixed 0-100 scale.
Gray peaks have no valid score. Hover for the score, the reported -log10 FDR
(capped at 100 by the source), and the summit in 0-based display coordinates.
Missing FDR and summit values appear as unavailable. See the
[UCSC track description](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=fiberSeqCompendium).

ReMap ChIP-seq peaks are colored by regulator within the loaded window and show
a tick at the reported summit when it is within the peak. Hover for the
regulator, cell or tissue, dataset name, and coordinates. The detailed peaks
load at 20 kb or closer.
[UCSC ReMap schema and display conventions](https://genome.ucsc.edu/cgi-bin/hgTables?db=hg38&hgta_doSchema=describe+table+schema&hgta_group=regulation&hgta_table=ReMapTFs&hgta_track=ReMap).

Sequence Designer's UCSC picker groups the GTEx V8 RNA-seq coverage tracks. The
in-track title names the assay and tissue, and hover labels the value as RNA-seq
read coverage. UCSC provides a representative sample for each tissue or cell
line, with the GTEx sample ID in the file URL.
[UCSC GTEx V8 coverage methods](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=gtexCov).

The merged long-read structural variant track distinguishes types by color and
keeps insertions at the reference positions reported by UCSC. Hover for source
databases, reference and insertion lengths, and reported allele counts and
frequencies. Counts are summed across databases, which can overlap. The minimum
frequency excludes zeros. To see example records, navigate to
`chr1:1,004,400-1,004,700` or `chr1:1,012,400-1,012,700`.
[UCSC merged long-read SV documentation](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=lrSvAll).

The UCSC ENCODE4 core collection signal tracks use an automatic range. The DNase
BigWigs report read-depth normalized signal. H3K4me3, H3K27ac and CTCF report
fold change over input control. ENCODE file metadata confirmed these statistics
for all 170 files per assay in the audited hg38 catalogue.
[UCSC collection](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=coreCcres)
and [ENCODE SCREEN methods](https://screen.encodeproject.org/index/about).

The hg38 GC content BigWig uses a 0-100 percent scale. The 470-way phastCons and
phyloP BigWigs use a 0-1 conservation probability scale and a signed score
scale, respectively. In phyloP, negative scores indicate acceleration and
positive scores indicate conservation.
[UCSC GC content](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=gc5BaseBw)
and
[470-way conservation](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=cons470way).

## Methylation, coverage and variants

Fiber-seq accessibility and methylation signals use a fixed 0-100 percent scale.
CpG haplotype differences use -100 to 100 percentage points, with positive
values indicating higher methylation on haplotype 1. At wider zoom, the native
reader shows mean bin values.
[UCSC Fiber-seq documentation](https://github.com/ucscGenomeBrowser/kent/blob/master/src/hg/makeDb/trackDb/human/hg38/fiberSeqCompendium.html)

The Human Methylation Atlas shows beta values from 0 to 1 for individual samples
and merged cell types. gnomAD pext uses a 0-1 expression fraction. Coverage
tracks distinguish fractions of samples reaching a read depth from the mean or
median read depth.
[UCSC methylation atlas](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=humanMethylationAtlasSignals&position=default)
·
[UCSC pext documentation](https://github.com/ucscGenomeBrowser/kent/blob/master/src/hg/makeDb/trackDb/human/hg38/gnomadPext.html)

ClinVar intervals show the reported clinical significance and review stars as
source annotations. gnomAD v4.1 CNV intervals show how many samples carry a
variant and the fraction of samples at that site. The structural variant
intervals instead show allele frequencies and the source quality filter.
[ClinVar review status](https://www.ncbi.nlm.nih.gov/clinvar/docs/review_status/)
·
[gnomAD structural variation](https://gnomad.broadinstitute.org/news/2024-03-gnomad-v4-structural-variants/)

Capture Long-read Sequencing (CLS) models show the transcript span at 20 kb or
closer. Hover for the model ID, strand, coordinates, exon count and supporting
sample count. The supporting sample count does not quantify expression.
Individual exon blocks require a Core reader that preserves BED12 arrays. The
standalone example includes adult heart; try `chr1:1,008,800-1,009,400`.
[UCSC CLS long-read RNA documentation](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=clsLongReadRnaTrack).

## HGNC, PanelApp and MaveDB annotations

The HGNC template labels intervals with the approved symbol and colors them by
locus group. Hover for the HGNC ID, gene name, locus type, and strand.
[UCSC HGNC track](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=hgnc)

PanelApp displays separate lanes when panel entries overlap. The colors encode
the provider's panel evidence level. Hover for the panel name, evidence level,
and mode of inheritance. Copy-number and repeat tracks also show the reported
variant type or repeat motif. The Genomics England and Australian files share a
template for each of the verified gene, copy-number region, and repeat schemas.
Evidence levels apply to the named panel.
[UCSC PanelApp tracks](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=panelApp)

MaveDB displays mapped assay footprints. Hover for the score-set ID, assay
description, strand, and mapped block count. The score-set ID identifies the
effect map on MaveDB. Individual scores require a Core reader that preserves the
genomic block arrays.
[UCSC MaveDB track](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=mavedb_maps)

## Audited BigWig labels

`signal-profiles.json` groups 454 UCSC BigWigs that had a checked header and
record sample in the November 2026 audit. The `files` keys are UCSC track IDs.
Values are exact paths on `https://hgdownload.soe.ucsc.edu`. A profile supplies
a score label for the tooltip, with a fixed domain only where the source defines
one. Consumers can apply it to `bigwig-v1.json` without changing any signal
values or the native lazy reader. Sequence Designer also shows the source track
label in the tooltip, including assay, biosample, strand or experiment count
where UCSC includes them. The matched file identity survives session reopen.

The ENCODE4 organ averages keep the original signal and use an automatic axis.
The separate ENCODE4 core-collection tracks retain their documented
normalization. The UK Biobank depletion BigWig stays on its native file scale.
The source description defines ranks on 0-100, and the sampled file header
reports 0-1, so the view uses the original values without conversion.

## Audited interval families

`interval-sources.json` maps 40 verified UCSC sources to their native templates.
Match both the UCSC track ID and the exact file path before using one of these
views. The 34 interval sources show native reference spans. Templates with lanes
pack overlapping records. The other six sources use native links. Scroll or zoom
into the stated range to load detail.

- JASPAR predicted motif matches show the TF, strand, reported BED score, and
  profile ID in the releases that provide one. The width limit is 500 bp.
- gnomAD BigBed sites use the reported annotation class for color and show the
  alleles, source filter, frequency and filtering frequency separately. Tooltip
  fields vary across v3.1, v3.1.1 and v4.1.1. The original AC and AF strings are
  retained, including slash-delimited values. The width limit is 1 kb. For these
  BigBed templates, register the hub's complete-text handler with the stock
  GenomeSpy embed API:

  ```js
  import { fullTextTooltip } from "./tooltip.mjs";

  await embed(container, spec, {
    tooltipHandlers: { fullText: fullTextTooltip },
  });
  ```

- Common dbVar intervals use the reported structural type for color and show the
  accession, reported length range, and allele frequency or frequency range.
- Verified UniProt protein features show the reported feature and protein
  accession. The neutral marks display the projected genomic span. BED12 exon
  blocks require native array support.

## Additional sites-only VCF profiles

The ALFA view names global and source population frequencies independently and
keeps `Number=A` values in the order of ALT alleles. HostSeq and SCHEMA declare
scalar `Number=1` frequencies. The views show them only on biallelic sites when
the value is available. SCHEMA separates cohort, case, and control frequencies.
IndiGenomes uses the generic allele and filter tooltip because its file does not
report an allele frequency. `vcf-sources.json` binds each reviewed profile to
its exact VCF and TBI URLs. Use those URLs as the template's `trackUrl` and
`indexUrl` params.

## Shared interval profiles

`intervalView.mjs` builds a native spec from verified BigBed metadata in
`interval-profiles.json`. Import `intervalView(id, url)` from the hub and use
the returned spec as a child in a GenomeSpy view. It returns undefined when the
UCSC ID and file URL do not match a reviewed record. The data stays with the
original provider, and the same view is used by Sequence Designer.

The shared view shows readable source fields in the tooltip, draws rounded
reference spans, and packs overlapping records into lanes. True BED3 files show
source, coordinates and span length. Muted palettes distinguish documented
structural variant types, mobile elements, and strand where that field has a
useful meaning. New category values use the neutral color while their original
text remains in hover. Native zoom hints use the same window parameter as lazy
reads.

## Verified links and repeat annotations

recount3 arcs connect the source intron boundaries. Muted colors distinguish the
published splice-motif classes and hover shows the source motif, strand,
supporting reads and supporting samples. GTEx arcs connect the variant to the
target gene's strand-specific transcription start. The probability key and hover
label the CAVIAR causal posterior probability, DAP-G variant PIP, and DAP-G
cluster PIP. Link height stays within the track when zooming into the span
between endpoints. The reported tissue appears in hover.

The gnomAD repeat view colors simple motifs by their reported motif length.
Hover keeps the exact motif and distinguishes genotyped samples from samples
passing filters. UniProt tracks with multiple feature types in one file color by
the reported annotation type. Single-category sources use a neutral fill with
the category name in hover.

## Audit coverage and source limits

The November 16, 2026 hg38 catalogue snapshot had 9,830 entries in the
full-format Sequence Designer preview. The profile batches improve 681 of those
entries, including 454 BigWigs, 223 BigBeds and four sites-only VCFs. The
remaining renderable entries already have reviewed views or units.

The picker shows the track documentation for sources UCSC flags as protected.
The import action is unavailable for those entries. In the audited snapshot, 31
sources were protected, 18 VCF headers declared sample genotype columns, 13
public file endpoints returned 404, and six BigBed sources had a readable header
with no record in the sampled windows. Sites-only validation checks the actual
VCF header on import. Public source availability can change.

Core 1.3.0 displays UCSC MaveDB assay footprints and transcript spans.
Genome-aligned assay matrices and native exon blocks require a reader that
preserves numeric BED12 arrays.
