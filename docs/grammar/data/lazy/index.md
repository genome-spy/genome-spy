---
# The numbered fragments follow the source order before the reference was split.
fragment_redirects:
  parameters: sequence/#indexed-fasta-parameters
  example: sequence/#indexed-fasta-example
  twobit-parameters: sequence/#twobit-parameters
  twobit-example: sequence/#2bit-example
  parameters_1: bigwig/#parameters
  example_1: bigwig/#example
  figwig-parameters: figwig/#parameters
  example_2: figwig/#example
  hic-parameters: hi-c/#hic-parameters
  example_3: hi-c/#juicer-example
  higlass-parameters: hi-c/#higlass-parameters
  triangle-track: hi-c/#triangle-track
  parameters_2: bigbed/#parameters
  example_4: bigbed/#example
  parameters_3: tabix-tsv/#parameters
  parameters_4: vcf/#parameters
  example_5: vcf/#example
  parameters_5: gff3/#parameters
  example_6: gff3/#example
  parameters_6: read-alignments/#parameters
  example_7: read-alignments/#example
  parameters_7: axis-and-scale/#axis-ticks-parameters
  example_8: axis-and-scale/#axis-ticks-example
  parameters_8: axis-and-scale/#axis-genome-parameters
  example_9: axis-and-scale/#axis-genome-example
  scale-groups-parameters: axis-and-scale/#scale-groups-parameters
  example_10: axis-and-scale/#scale-groups-example
---

# Lazy Data Sources

Set `data.lazy.type` to the reader or generator you want. For example,
this BigWig track requests signal values as you navigate the hg38 genome.

```json
{
  "assembly": "hg38",
  "data": {
    "lazy": {
      "type": "bigwig",
      "url": "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw"
    }
  }
}
```

For genomic tracks, choose an [assembly](../../genomic-coordinates.md)
that matches the file. If you embed GenomeSpy with the
[minimal entry point](../../../api/embedding.md#minimal), import the optional
reader modules you use.

## Data sources

| Data | Source | What you get |
| --- | --- | --- |
| Reference sequence | [Indexed FASTA](sequence.md#indexed-fasta){#indexed-fasta} or [UCSC 2bit](sequence.md#ucsc-2bit){#ucsc-2bit} | Chunks of bases |
| Signal | [BigWig](bigwig.md){#bigwig} or [FigWig](figwig.md){#figwig} | Scores at the current resolution |
| Intervals | [BigBed](bigbed.md){#bigbed} or [Tabix TSV](tabix-tsv.md){#tabix-tsv} | Records with file-specific fields |
| Alignments | [BAM](read-alignments.md){#bam} | Individual read alignments |
| Contact matrices | [Juicer .hic](hi-c.md#juicer-hic){#juicer-hic} or [HiGlass](hi-c.md#higlass){#higlass} | Raster tiles |
| Guides | [Axis ticks](axis-and-scale.md#axis-ticks){#axis-ticks}, [axis genome](axis-and-scale.md#axis-genome){#axis-genome} or [scale groups](axis-and-scale.md#scale-groups){#scale-groups} | Tick labels, chromosomes or group boundaries |
| Variants | [VCF](vcf.md){#vcf} | Variant records and sample calls |
| Annotations | [GFF3](gff3.md){#gff3} | Hierarchical features |

## What changes as you zoom?

For single-axis genomic files, `channel` selects the scale to follow and
defaults to `"x"`. The visible span is the length of that scale's domain.

- **Windowed tracks.** Indexed FASTA, 2bit, BigBed, BAM and Tabix readers
  request data when the visible span is at most `windowSize`. If a track is
  empty at a broad zoom level, zoom in. A request can cover more than the
  visible region so that a short pan can reuse the result.
- **Signals.** BigWig and FigWig adjust resolution to the visible span and
  available pixels. Zooming in can reveal peaks hidden by summary values.
- **Matrices.** Juicer and HiGlass select tiles at a resolution suited to
  the viewport.
- **Guides.** Scale-derived sources generate rows locally. Ticks can change
  with the visible domain. Chromosomes and full-domain group boundaries
  stay fixed as you pan.

For multiple tracks backed by separate files, see
[URL templates and multiple files](../multi-url.md).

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
