# Lazy Data Sources

_Lazy_ data sources load data on-demand in response to user interactions. Unlike
[eager](eager.md) sources, most lazy data sources support indexing, which offers
the capability to retrieve and load data partially and incrementally, as users
navigate the genome. This is especially useful for very large datasets that are
infeasible to load in their entirety.

!!! note "How it works"

    Most lazy data sources observe the scale domains of the view where the data
    source is specified. When the domain changes as a result of a user interaction,
    the data source requests a new subset. For single-axis genomic sources,
    `channel` selects the scale to observe and defaults to `"x"`.

Lazy data sources are specified using the `lazy` property of the `data` object.
Unlike in eager data, the `type` of the data source must be specified explicitly:

```json title="Example: Specifiying a lazy data source"
{
  "data": {
    "lazy": {
      "type": "bigwig",
      "url": "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw"
    }
  },
  ...
}
```

Some lazy sources also support advanced
[URL templates and multiple files](multi-url.md), which are useful in complex
cohort visualizations that load per-sample signal or partitioned variant files.

## Loading progress

BigWig, BigBed, BAM, Tabix-backed sources, and raw FigWig reads can show a
percentage when one reader call for the viewport reports intermediate byte
counts and a total.
BAM and Tabix show `Loading index...` when index and header setup is still
pending after half a second. FigWig summaries and windows that need multiple
independent reads show `Loading...`.

## Loaded window

On a BAM, BigBed, BigWig, FigWig, Tabix TSV, GFF3 or VCF source, set
`metadataParam` to name a read-only parameter for the view and its descendants.
Its `loadedDomain` is the **linearized genomic domain** of the published data,
including prefetch. The two numbers are offsets in base pairs from the start of
the [genome assembly](../genomic-coordinates.md). The start is inclusive and the
end is exclusive. For example, if the first chromosome is 100 bp long,
`[90, 110]` covers its last 10 bases and the first 10 bases of the next
chromosome.

Compare the interval with `domain('x')` on an ascending x scale to check whether
the source covers the viewport. For a source monitoring y, use `domain('y')`
instead.

```json
{
  "data": {
    "lazy": { "type": "bam", "url": "reads.bam", "metadataParam": "bam" }
  },
  "params": [
    {
      "name": "covered",
      "expr": "bam.loadedDomain != null && bam.loadedDomain[0] <= domain('x')[0] && domain('x')[1] <= bam.loadedDomain[1]"
    }
  ]
}
```

While you pan, the previous interval stays in place until the new data and
metadata arrive together. A cancelled or failed pan leaves it unchanged.
`loadedDomain` is `null` initially and when a change such as a new URL
invalidates the data. Other statistics, including `windowSpan`, retain their
last published values until the next successful load.

An empty result still has a loaded interval. Coverage describes the window
queried for the participating files. It does not imply a feature at every base
or include files skipped by a [multi-file source](multi-url.md).

## Indexed FASTA

The `"indexedFasta"` source enable fast random access to a reference sequence.
It loads the sequence as three consecutive chuncks that cover and flank the
currently visible region (domain), allowing the user to rapidly pan the view.
Each row in the chunks has the following fields: `chrom`
(string), `start` (integer), and `sequence` (a string of bases).

### Parameters

SCHEMA IndexedFastaData

### Example

The visualization below shows a sequence track backed by an indexed FASTA
source. GenomeSpy fetches new sequence only when the visible region is smaller
than the source window size (default: 7000 bp). The [Indexed FASTA Six-Frame
Translation](../../examples/genomic-data/indexed-fasta-six-frame-translation.md)
example builds on this source with reference bases and translated reading frames.

EXAMPLE examples/docs/grammar/data/lazy/indexed-fasta-sequence-track.json height=60 spechidden

!!! disclaimer ""

    The visualization uses a mirrored, indexed copy of UCSC's hg38 / GRCh38
    reference FASTA from
    [goldenPath/hg38/bigZips/latest/hg38.fa.gz](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.fa.gz).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use, subject to any upstream
    restrictions noted for the original assembly data.

The data source is based on [GMOD](http://gmod.org/)'s
[indexedfasta-js 5.0.7](https://github.com/GMOD/indexedfasta-js/tree/v5.0.7)
library.

## UCSC 2bit

The `"twobit"` source reads the visible reference sequence from a UCSC 2bit
file. The file contains its own index. Configure the locus scale with an
assembly whose contig names and lengths match the reference.

Like indexed FASTA, the source returns rows with `chrom`, a zero-based `start`,
and `sequence`. The sequence preserves unknown bases and lowercase soft masking.
The reader supports little-endian 2bit files.

### Parameters {#twobit-parameters}

SCHEMA TwoBitData

### Example {#twobit-example}

The track shows the same hg38 interval as the indexed FASTA example above.

EXAMPLE examples/docs/grammar/data/lazy/twobit-sequence-track.json height=60

!!! disclaimer ""

    Reference sequence from the UCSC Genome Browser's hg38 (GRCh38) assembly.
    The track reads `hg38.2bit` directly from UCSC.
    [UCSC hg38 downloads](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/)

The data source is based on [GMOD](https://gmod.org/)'s
[twobit-js 6.0.14](https://github.com/GMOD/twobit-js/tree/v6.0.14) library.

## BigWig

The `"bigwig"` source loads continuous signals such as coverage from BigWig
files. It fetches data for the visible region and its surroundings, adjusting
the window size and resolution as you zoom.

Each row contains `chrom` (string), `start` (integer), `end` (integer), and
`score` (number). GenomeSpy stores both raw scores and zoom-level summary means
as 32-bit floating-point numbers. Rounding can affect filters that compare a
summary score with an exact threshold.

For advanced per-sample signal views, BigWig can use
[URL templates](multi-url.md) to load a bounded set of files and attach the
sample identifier to each returned row.

### Parameters

SCHEMA BigWigData

### Example

The visualization below shows the GC content of the human genome in 5-base windows.
When you zoom in, the resolution of the data automatically increases.

EXAMPLE examples/docs/grammar/data/lazy/bigwig-gc-content.json height=120 spechidden

!!! disclaimer ""

    The visualization uses UCSC's hg38 GC Percent in 5-base windows track,
    distributed as
    [goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use.

The data source is based on [GMOD](http://gmod.org/)'s
[bbi-js 9.3.3](https://github.com/GMOD/bbi-js/tree/v9.3.3) library.

## Figwig

The `"figwig"` source loads multiple signal tracks from one
[Figwig](https://github.com/jmschrei/figwig) file. Rows contain `chrom`, `start`,
`end`, `score`, and `sampleId`, where `sampleId` is the stored track name.
GenomeSpy App can also use embedded track attributes as
[sample metadata](../../sample-collections/metadata-sources.md#figwig-backend).

### Parameters {#figwig-parameters}

SCHEMA FigWigData

The default favors interactive browsing. Its coarser summaries can hide narrow
features and change comparisons between tracks with different amounts of missing
data. For example, ten observed bases scoring 10 in a 100-base bin have an
observed-base mean of **10**, but a zero-filled summary mean of **1**. A wholly
missing summary bin appears as zero rather than missing.

Choose `mode: "exact"` when raw-derived, missing-aware bin means are required;
broad views can then read substantial raw data. Statistics calculated from
displayed bins, including brush summaries, still depend on binning and brush
boundaries. At close zooms, both modes use the same raw queries and resolution.

### Example

This [sample collection](../../sample-collections/visualizing.md) source follows
the App's sample filters:

```json
{
  "data": {
    "lazy": {
      "type": "figwig",
      "url": "signals.fw",
      "tracks": { "expr": "visibleSamples" }
    }
  }
}
```

The data source uses the
[`@genome-spy/figwig`](https://www.npmjs.com/package/@genome-spy/figwig) library.

## Juicer .hic

The `"hic"` source reads a Juicer contact matrix in place over HTTP. The server
must support byte-range requests. For a cross-origin file, it must also allow
the page's origin. Exposing the `Content-Range` header lets GenomeSpy validate
the returned byte range.

Use a locus assembly that matches the file. As you zoom, GenomeSpy chooses a
bin size for the view from the resolutions stored in the `.hic` file.

A genome-wide view can require too many raster tiles even at the largest bin
size in the file. If this happens, set the initial locus scale `domain` to a
smaller region, as in the example below.

Raw counts are the default. Bind `normalization` to a parameter to switch
methods interactively, as in the example below. The requested method must be
available for the visible chromosomes and resolution.

Each record is a [raster tile](../mark/raster.md#tile-format). Bind the `column`
and `row` dimensions to `x` and `y` with `type: "locus"`, and encode color using
the `value` field. Each tile's `binSize` gives the matrix resolution in base
pairs. At a chromosome's end, the final cell can have a shorter `step`.

With the [minimal entry point](../../api/embedding.md#minimal), import
`@genome-spy/core/data/sources/lazy/hicSource.js` to register this source.

### Parameters {#hic-parameters}

SCHEMA HicData

### Example

EXAMPLE examples/docs/grammar/data/lazy/hic-triangle-track.json height=240 spechidden

!!! disclaimer ""

    This example shows part of chromosome 7 in the hg19 GM12878 DpnII contact map.
    The file was rebuilt for the GenomeSpy examples with only intrachromosomal
    contacts and recalculated normalization, following the [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/main/recipes/geo-gm12878-dpnii-hic).
    The data come from Rao et al. (2014), the Aiden lab at Baylor College of
    Medicine, and the ENCODE Consortium. Source records are in
    [GEO GSE63525](https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE63525)
    and [ENCODE ENCSR968KAY](https://www.encodeproject.org/experiments/ENCSR968KAY/).

## HiGlass

The `"higlass"` source loads a Hi-C contact matrix from a HiGlass tile server.
It selects tiles and bin sizes as you pan and zoom. Use a square-bin matrix
tileset and the matching genome assembly, including chromosome names, order, and
lengths.

With the [minimal entry point](../../api/embedding.md#minimal), import
`@genome-spy/core/data/sources/lazy/hiGlassSource.js` to enable this source.

Each data record is a [raster tile](../mark/raster.md#tile-format) with `column`
and `row` dimensions and contact values in `fields.value`. The `binSize` field
gives the matrix resolution in base pairs and equals the dimensions' `step`.

### Parameters {#higlass-parameters}

SCHEMA HiGlassData

The raster mark guide shows a
[rectangular contact map](../mark/raster.md#rectangular-contact-map).

### Example {#triangle-track}

Set the [view projection](../projection.md#triangle-projection) to `"triangle"`
and bind both raster dimensions. HiGlass selects tiles for the projected
viewport, and the raster draws them against a single horizontal locus axis.
Track height limits the visible contact distance. Set `projection: null` to
display a rectangular matrix with the same encodings. The logarithmic color
domain follows the loaded tiles and stays stable while you pan within the same
tile set. Cells in clipped parts of a tile can affect the visible contrast.

EXAMPLE examples/docs/grammar/data/lazy/higlass-triangle-track.json height=210 spechidden

!!! disclaimer ""

    This example loads raster tiles from [higlass.io](https://higlass.io) for the
    hg19 GM12878 MboI contact map (all replicates) from
    [Rao et al. (2014)](https://pmc.ncbi.nlm.nih.gov/articles/PMC5635824/).

## BigBed

The `"bigbed"` source enables the retrieval of segmented data, such as annotated
genomic regions stored in BigBed files. The fields and their types are determined
by the file's embedded AutoSQL schema, or by the standard BED schema when the
file does not include one.

### Parameters

SCHEMA BigBedData

### Example

The visualization below displays the "ENCODE Candidate Cis-Regulatory Elements (cCREs) combined from all cell types" dataset for the hg38 genome.

EXAMPLE examples/docs/grammar/data/lazy/bigbed-ccre-track.json height=85 spechidden

!!! disclaimer ""

    The visualization uses the ENCODE Registry of candidate cis-Regulatory
    Elements (cCREs), distributed by UCSC as
    [gbdb/hg38/encode3/ccre/encodeCcreCombined.bb](https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode3/ccre/encodeCcreCombined.bb);
    see ENCODE Encyclopedia Version 2: [Genomic and Transcriptomic
    Annotations](https://www.encodeproject.org/data/annotations/). ENCODE data
    may be freely downloaded, analyzed, and published without restriction, and
    UCSC also states that its downloadable data files are freely available for
    public and commercial use.

The data source is based on [GMOD](http://gmod.org/)'s
[bbi-js 9.2.1](https://github.com/GMOD/bbi-js/tree/v9.2.1) and
[bed-js 2.2.6](https://github.com/GMOD/bed-js/tree/v2.2.6) libraries.

## Tabix TSV

The `"tabix"` source enables the retrieval of tab-separated records stored in
a bgzip-compressed, tabix-indexed file. It returns plain objects using the
field names from `columns`, from a commented header line in the tabix file
header, or from the first row of a plain TSV header. Field types are inferred
automatically unless you provide `parse` (see [eager data sources](eager.md#tabular-formats)
for the supported syntax). If the file uses bare chromosome names, set
`addChrPrefix` to `true` to align them with GenomeSpy's UCSC-style genomes.

Advanced multi-file Tabix views can use a URL template together with an
`indexUrl` template. See [URL templates and multiple files](multi-url.md).

When switching between files at different resolutions, use the same
parameter in the `url` and `windowSize` expressions. Set `debounce` to
zero to request each resolution during continuous zoom.

### Parameters

SCHEMA TabixTsvData

Indexed retrieval is based on [GMOD](http://gmod.org/)'s
[tabix-js 3.2.2](https://github.com/GMOD/tabix-js/tree/v3.2.2) library.

## VCF

The tabix-based `"vcf"` source retrieves variants in the visible genomic region
from bgzip-compressed, tabix-indexed [VCF files](https://samtools.github.io/hts-specs/VCFv4.3.pdf).

Rows follow the `Variant` object format from GMOD's
[vcf-js 7.0.9](https://github.com/GMOD/vcf-js/tree/v7.0.9) library, with fields
such as `CHROM`, `POS`, `ID`, `REF`, `ALT`, `QUAL`, `FILTER`, and `INFO`. This
parser-derived format will remain in GenomeSpy 1.x. GenomeSpy 2.0 will use a
standardized row format.

GenomeSpy materializes sample values in `SAMPLES` and omits `GENOTYPES`.
With an explicit field list in a [leading `project`](../transform/project.md#source-pruning),
GenomeSpy skips building `SAMPLES` if the projection omits it. Include
`SAMPLES` or a path such as `SAMPLES.sample1.GT` when the view needs per-sample
values.

For partitioned VCF files, use the same multi-file mechanism as Tabix. Complex
multi-sample VCF row shaping may still require additional transforms.

Small VCF files that do not need indexed region queries can also be loaded
directly with the eager [`url` data source](eager.md#vcf).

### Parameters

SCHEMA VcfData

### Example

The visualization below shows ClinVar variants loaded from a tabix-indexed VCF
file and reshaped for a small-variant classification track. For a fuller
explanation of the track, see [ClinVar Small-Variant Classifications](../../examples/genomic-data/clinvar-variants.md).

EXAMPLE examples/docs/examples/genomic-data/clinvar-variants.json height=130 spechidden

!!! disclaimer ""

    The visualization uses a mirrored copy of the ClinVar GRCh38 VCF release
    from NCBI's
    [ClinVar FTP downloads](https://www.ncbi.nlm.nih.gov/clinvar/docs/maintenance_use/).
    ClinVar asks that redistributed data be attributed to ClinVar as the data
    source.

## GFF3

The tabix-based `"gff3"` source enables the retrieval of hierarchical data, such
as genomic annotations stored in GFF3 files. GenomeSpy currently exposes the
[gff-nostream 3.0.11 object
format](https://github.com/GMOD/gff-nostream/blob/v3.0.11/README.md#object-format)
directly. This parser-defined format will remain in GenomeSpy 1.x and will be
replaced by a standardized row format in GenomeSpy 2.0. The
[flatten](../transform/flatten.md) and [project](../transform/project.md)
transforms are useful when extracting child features and attributes from the
hierarchical data structure. See the visualization below.

### Parameters

SCHEMA Gff3Data

### Example

The visualization below loads the human (GRCh38.p13)
[GENCODE](https://www.gencodegenes.org/) v43 annotation dataset from a
tabix-indexed GFF3 file. For a fuller explanation of the track, see [GENCODE
Gene Annotations from GFF3](../../examples/genomic-data/gencode-gff3-gene-annotations.md).

EXAMPLE examples/docs/examples/genomic-data/gff3-gene-annotations.json height=360 spechidden

!!! disclaimer ""

    The visualization uses a sorted and bgzip-compressed copy of the GENCODE
    human [release 43 (GRCh38.p13) comprehensive gene annotation
    GFF3](https://www.gencodegenes.org/human/release_43.html). GENCODE states
    that all project data are open access.

The data source is based on [GMOD](http://gmod.org/)'s
[tabix-js 3.2.2](https://github.com/GMOD/tabix-js/tree/v3.2.2) and
[gff-nostream 3.0.11](https://github.com/GMOD/gff-nostream/tree/v3.0.11)
libraries.

## BAM

The `"bam"` source loads read alignments from indexed BAM files for the visible
genomic region. It returns one row per read with alignment coordinates, CIGAR,
MAPQ, sequence, base qualities, selected SAM tags, and selected SAM flag
booleans.

Returned fields:

| Field             | Type     | Description                                                                      |
| ----------------- | -------- | -------------------------------------------------------------------------------- |
| `chrom`           | string   | Chromosome name, normalized to the active genome's chromosome naming convention. |
| `start`           | number   | Alignment start position.                                                        |
| `end`             | number   | Alignment end position.                                                          |
| `name`            | string   | Read name.                                                                       |
| `cigar`           | string   | CIGAR string, or `"*"` when unavailable.                                         |
| `mapq`            | number   | Mapping quality.                                                                 |
| `strand`          | string   | Read strand: `"+"` or `"-"`.                                                     |
| `seq`             | string   | Read sequence.                                                                   |
| `qual`            | number[] | Base quality values, when available.                                             |
| `md`              | string   | `MD` tag value, when available.                                                  |
| `flags`           | number   | Raw SAM flag value.                                                              |
| `isPaired`        | boolean  | Whether the read is paired.                                                      |
| `isProperPair`    | boolean  | Whether the read is mapped as a proper pair.                                     |
| `isDuplicate`     | boolean  | Whether the read is marked as duplicate.                                         |
| `isQcFail`        | boolean  | Whether the read failed vendor quality checks.                                   |
| `isSecondary`     | boolean  | Whether the alignment is secondary.                                              |
| `isSupplementary` | boolean  | Whether the alignment is supplementary.                                          |
| `tag_<TAG>`       | any      | Value of each SAM tag listed in the `tags` parameter, e.g. `tag_HP`.             |

The source decodes additional SAM tags only when requested in `tags`. Each
listed tag, such as haplotype (`HP`) or cell barcode (`CB`), becomes a field named
`tag_` plus the tag name, and is `undefined` for reads that lack it:

```json
{
  "data": {
    "lazy": { "type": "bam", "url": "reads.bam", "tags": ["HP"] }
  },
  "encoding": {
    "color": { "field": "tag_HP", "type": "nominal" }
  }
}
```

With an explicit field list in a [leading `project`](../transform/project.md#source-pruning),
GenomeSpy can skip extracting omitted read names, CIGAR strings, sequences,
base qualities, and SAM tags, including `md`.

The default tooltip shows the hovered row's fields after projection, using any
aliases from `project`. Set [`encoding.tooltip`](../mark/index.md#other-channels)
to choose which of those fields to display.

For custom alignment views, [`flattenCigar`](../transform/flatten-cigar.md) and
[`alignmentMismatches`](../transform/alignment-mismatches.md) reshape BAM rows.
Include `qual` in the projection if `alignmentMismatches` needs to report
base-quality scores. The [BAM Read Alignments example](../../examples/genomic-data/bam-read-alignments.md)
shows coverage, CIGAR annotations, insertions, and mismatch evidence.

### Parameters

SCHEMA BamData

### Example

EXAMPLE examples/docs/grammar/data/lazy/bam-read-alignments.json height=350 spechidden

!!! disclaimer ""

    The visualization uses a mirrored copy of UCSC's
    [bamExample.bam](http://genome.ucsc.edu/goldenPath/help/examples/bamExample.bam),
    which the UCSC BAM format documentation describes as 1000 Genomes read
    alignments for individual NA12878 on hg18. UCSC states that its downloadable
    data files are freely available for public and commercial use, and the
    underlying 1000 Genomes / IGSR data are also openly available.

The data source is based on [GMOD](http://gmod.org/)'s
[bam-js 7.3.3](https://github.com/GMOD/bam-js/tree/v7.3.3) library.
The row format above is a GenomeSpy adaptation of `bam-js` records. It will
remain in GenomeSpy 1.x and will be replaced by a standardized row format in
GenomeSpy 2.0.

## Axis ticks

The `"axisTicks"` data source generates a set of ticks for the specified channel.
While GenomeSpy internally uses this data source for generating axis ticks, you
also have the flexibility to employ it for creating fully customized axes
according to your requirements. Each generated row has `value` and `label`
fields.

### Parameters

SCHEMA AxisTicksData

### Example

The visualization below generates approximately three ticks for the `x` axis.

EXAMPLE examples/docs/grammar/data/lazy/axis-ticks.json height=80 spechidden

## Axis genome

The `axisGenome` data source, in fact, does not dynamically update data.
However, it provides a convenient access to the genome (chromosomes) of the
given channel, allowing creation of customized chromosome ticks or annotations.
Each generated row has the following fields: `name`, `size`
(in bp), `continuousStart` (linearized coordinate), `continuousEnd`, `odd`
(boolean), and `number` (1-based index).

### Parameters

SCHEMA AxisGenomeData

### Example

EXAMPLE examples/docs/grammar/data/lazy/axis-genome.json height=150 spechidden

## Scale groups

The `"scaleGroups"` source generates endpoints for outlines and guides around
[band, point, index, or locus scale groups](../scale.md#grouping-gaps). It uses
the following data declaration:

```json
{ "data": { "lazy": { "type": "scaleGroups", "channels": ["x", "y"] } } }
```

One channel produces `xGroup`, `xStart`, and `xEnd` (or the corresponding `y`
fields). Two channels produce one row for each pair of groups. Group numbers
start at zero in domain order and can change when cuts change. With gaps
disabled, a nonempty axis contributes one group.

For band scales, Start and End identify the categories at the outer edges of
each group. Encode Start with `band: 0` and End with `band: 1` to cover the whole
group. Reversing the range swaps the endpoint categories while preserving group
numbering. Point groups span their first and last point centers; a group
containing only one point has no length.

Index and locus endpoints are nonnegative, half-open numeric coordinates.
Groups cover the full domain and remain unchanged during pan, zoom, and resize.
Locus groups span the full assembly, including chromosomes without loaded data.
Index groups use an authored domain when present, otherwise the extent of the
initial data. Later streaming data does not extend that inferred domain. An
authored domain can use an expression to update the full bounds; a domain linked
to a selection uses its full bounds independently of the selection.

An outline layer shares the data-bearing view's scales and sets view-level
`domainInert: true` so its generated endpoints do not enlarge those domains.

### Parameters {#scale-groups-parameters}

SCHEMA ScaleGroupsData

### Example

This index-scale heatmap has three column groups and three row groups. The
`scaleGroups` source generates their nine combinations, and the final layer
draws a gray rectangle around each group above the cells. The generated
`xStart`/`xEnd` and `yStart`/`yEnd` fields provide the rectangle's half-open
interval endpoints.

EXAMPLE examples/docs/grammar/data/lazy/scale-groups.json height=320

Mark-local [`clamp: true`](../mark/index.md#clamping-positions) keeps outline
endpoints within the viewport, while `clip: false` keeps the full strokes
visible at its edges.
