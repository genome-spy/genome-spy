# Read Alignments

The `"bam"` source loads alignments overlapping the current genomic region.
For `reads.bam`, GenomeSpy looks for `reads.bam.bai`. Set `indexUrl` if the
index is elsewhere. Choose the reference assembly used for alignment and
start with a region within the [loading window](index.md#what-changes-as-you-zoom).

```json
{ "data": { "lazy": { "type": "bam", "url": "reads.bam" } } }
```

## Returned fields

Each row describes one alignment. A read can have multiple alignments.
The interval on the reference is zero-based and half-open.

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

## Optional fields and transforms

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

With an explicit field list in a [leading `project`](../../transform/project.md#source-pruning),
GenomeSpy can skip extracting omitted read names, CIGAR strings, sequences,
base qualities, and SAM tags, including `md`.

The default tooltip shows the hovered row's fields after projection, using any
aliases from `project`. Set [`encoding.tooltip`](../../mark/index.md#other-channels)
to choose which of those fields to display.

For custom alignment views, [`flattenCigar`](../../transform/flatten-cigar.md) and
[`alignmentMismatches`](../../transform/alignment-mismatches.md) reshape BAM rows.
Include `qual` in the projection if `alignmentMismatches` needs to report
base-quality scores. The [BAM Read Alignments example](../../../examples/genomic-data/bam-read-alignments.md)
shows coverage, CIGAR annotations, insertions, and mismatch evidence.

## Parameters

SCHEMA BamData

## Example

Compare the coverage track with the reads below it. The upper track counts
overlapping alignment intervals. The lower track packs the same intervals
into lanes and colors them by strand.

EXAMPLE examples/docs/grammar/data/lazy/bam-read-alignments.json height=350 spechidden

!!! disclaimer ""

    The visualization uses a mirrored copy of UCSC's
    [bamExample.bam](http://genome.ucsc.edu/goldenPath/help/examples/bamExample.bam),
    which the UCSC BAM format documentation describes as 1000 Genomes read
    alignments for individual NA12878 on hg18. UCSC states that its downloadable
    data files are freely available for public and commercial use, and the
    underlying 1000 Genomes / IGSR data are also openly available.

GenomeSpy 1.x uses the alignment fields above, adapted from
[`@gmod/bam`](https://github.com/GMOD/bam-js). Expect changes to the row
format in GenomeSpy 2.0.
