# Lazy Data Sources

_Lazy_ data sources load data on-demand in response to user interactions. Unlike
[eager](../eager/index.md) sources, most lazy data sources support indexing, which offers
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
[URL templates and multiple files](../multi-url.md), which are useful in complex
cohort visualizations that load per-sample signal or partitioned variant files.

## Data sources

- [Indexed FASTA](sequence.md#indexed-fasta){#indexed-fasta} and
  [UCSC 2bit](sequence.md#ucsc-2bit){#ucsc-2bit}
- [BigWig](bigwig.md){#bigwig}
- [FigWig](figwig.md){#figwig}
- [BigBed](bigbed.md){#bigbed}
- [Tabix TSV](tabix-tsv.md){#tabix-tsv}
- [VCF](vcf.md){#vcf}
- [GFF3](gff3.md){#gff3}
- [Read alignments (BAM)](read-alignments.md){#bam}
- [Juicer .hic](hi-c.md#juicer-hic){#juicer-hic} and
  [HiGlass](hi-c.md#higlass){#higlass}
- [Axis ticks](axis-and-scale.md#axis-ticks){#axis-ticks},
  [axis genome](axis-and-scale.md#axis-genome){#axis-genome}, and
  [scale groups](axis-and-scale.md#scale-groups){#scale-groups}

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
the [genome assembly](../../genomic-coordinates.md). The start is inclusive and the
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
or include files skipped by a [multi-file source](../multi-url.md).
