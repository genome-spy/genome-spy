---
title: Genomic Coordinates and Genome Assemblies
---

# Genomic Coordinates

![Placeholder](../img/coordinate-linearization.svg){ align=right }

GenomeSpy can visualize genomic coordinates by concatenating chromosomes (or
other contigs) into one continuous axis. To do that, it needs contig sizes and
their preferred order. This information usually comes from a genome assembly.

A common setup is to define a default assembly at the top level with the
`assembly` property:

```json
{
  "assembly": "hg38",
  ...
}
```

If different axes use different coordinate systems (for example, synteny or
cross-species dot plots), set `assembly` separately in each locus scale:

```json
{
  "encoding": {
    "x": {
      "type": "locus",
      "scale": { "type": "locus", "assembly": "hg19" }
    },
    "y": {
      "type": "locus",
      "scale": { "type": "locus", "assembly": "hg38" }
    }
  }
}
```

See [Synteny between assemblies](#synteny-between-assemblies) for a complete
example.

When every locus scale sets `scale.assembly`, root `assembly` is optional.
Also, if root `assembly` is omitted and `genomes` has exactly one entry, that
single entry is used as the default assembly.

## Supported genomes

The built-in assemblies use UCSC names and lengths for the main chromosomes and
mitochondrial sequence.

| `assembly` | Organism                      | Reference build                   | UCSC chromosome sizes                                                                             |
| ---------- | ----------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------- |
| `hg38`     | Human                         | GRCh38                            | [hg38.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/hg38.chrom.sizes)      |
| `hg19`     | Human                         | GRCh37                            | [hg19.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/hg19/bigZips/hg19.chrom.sizes)      |
| `hg18`     | Human                         | NCBI Build 36.1                   | [hg18.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/hg18/bigZips/hg18.chrom.sizes)      |
| `hs1`      | Human                         | T2T-CHM13v2.0 (`GCA_009914755.4`) | [hs1.chrom.sizes.txt](https://hgdownload.soe.ucsc.edu/goldenPath/hs1/bigZips/hs1.chrom.sizes.txt) |
| `mm39`     | Mouse                         | GRCm39                            | [mm39.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/mm39/bigZips/mm39.chrom.sizes)      |
| `mm10`     | Mouse                         | GRCm38                            | [mm10.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/mm10/bigZips/mm10.chrom.sizes)      |
| `mm9`      | Mouse                         | NCBI Build 37                     | [mm9.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/mm9/bigZips/mm9.chrom.sizes)         |
| `dm6`      | Fruit fly (_D. melanogaster_) | BDGP Release 6 + ISO1 MT          | [dm6.chrom.sizes](https://hgdownload.soe.ucsc.edu/goldenPath/dm6/bigZips/dm6.chrom.sizes)         |

Human assemblies order `chr1` through `chr22`, and mouse assemblies order `chr1`
through `chr19`, each followed by `chrX`, `chrY`, and `chrM`. The `dm6` contigs
are ordered by decreasing length.

When combining alignments, annotations, and reference sequence tracks, use the
same reference analysis set. Even when chromosome names and lengths match,
sequence coordinates can differ. If your analysis set uses a different contig
list or naming scheme, define a [custom genome](#custom-genomes).

## Custom genomes

Reusable custom assemblies are defined under root `genomes`, which maps assembly
names to their configurations.

### As a `chrom.sizes` file

The `chrom.sizes` file is a two-column text file with the chromosome names and
their sizes. You may want to use the UCSC Genome Browser's
[fetchChromSizes](http://hgdownload.soe.ucsc.edu/admin/exe/linux.x86_64/fetchChromSizes)
script to download the sizes for a genome assembly. GenomeSpy does not filter
out any alternative contigs or haplotypes, so you may want to preprocess the
file before using it.

Example:

```json
{
  "genomes": {
    "myAssembly": {
      "url": "https://genomespy.app/data/genomes/hg19/chrom.sizes"
    }
  },
  "assembly": "myAssembly",
  ...
}
```

### Within the specification

You can provide a named genome definition directly in root `genomes` using the
`contigs` property. The contigs are an array of objects with the `name` and
`size` properties.

Example:

```json
{
  "genomes": {
    "dm6custom": {
      "contigs": [
        {"name": "chr3R", "size": 32079331 },
        {"name": "chr3L", "size": 28110227 },
        {"name": "chr2R", "size": 25286936 },
        {"name": "chrX",  "size": 23542271 },
        {"name": "chr2L", "size": 23513712 },
        {"name": "chrY",  "size": 3667352 },
        {"name": "chr4",  "size": 1348131 }
      ]
    }
  },
  "assembly": "dm6custom",
  ...
}
```

### Inline in `scale.assembly`

For one-off assemblies, you can define the assembly object directly in a locus
scale.

Inline objects are anonymous and must define exactly one of:

- `contigs`
- `url`

Example (`contigs` inline):

```json
{
  "mark": "point",
  "encoding": {
    "x": {
      "chrom": "chrom",
      "pos": "pos",
      "type": "locus",
      "scale": {
        "type": "locus",
        "assembly": {
          "contigs": [
            { "name": "chr1", "size": 248956422 },
            { "name": "chr2", "size": 242193529 }
          ]
        }
      }
    }
  }
}
```

Example (`url` inline):

```json
{
  "mark": "point",
  "encoding": {
    "x": {
      "chrom": "chrom",
      "pos": "pos",
      "type": "locus",
      "scale": {
        "type": "locus",
        "assembly": {
          "url": "https://genomespy.app/data/genomes/hg19/chrom.sizes"
        }
      }
    }
  }
}
```

If the same assembly is reused across multiple scales, define it once in root
`genomes` and reference it by name.

!!! note "Legacy root `genome`"

    Root `genome` is still supported for backward compatibility, but it is
    deprecated. Use `genomes` and `assembly` in new specifications.

## Encoding genomic coordinates

When an assembly can be resolved (from `scale.assembly` or root `assembly`), you
can encode genomic coordinates by specifying the chromosome (`chrom`) and
position (`pos`) fields as follows:

```json
{
  ...,
  "encoding": {
    "x": {
      "chrom": "Chr",
      "pos": "Pos",
      "offset": 1,
      "type": "locus"
    },
    ...
  }
}
```

The example above specifies that the _chromosome_ is read from the `"Chr"` field
and the _intra-chromosomal position_ from the `"Pos"` field. The `"locus"` data
type pairs the channel with a [`"locus"`](scale.md#locus-scale)
scale, which provides a chromosome-aware axis. However, you can also use the
`field` property with the locus data type if the coordinate has already been
linearized. The `offset` property is explained [below](#coordinate-counting).

With `chrom` and `pos`, GenomeSpy automatically runs
[`linearizeGenomicCoordinate`](transform/linearize-genomic-coordinate.md) after
the view's transforms. It adds a field containing the linearized position and
uses that field for the channel. You can also run the transform explicitly if
you need the result earlier in the data flow.

Linearization skips a row if any requested position is missing, empty or
non-finite. For example, an interval needs both endpoints, but a point layer
that uses only the start can still show a row with a missing end. Zero and
numeric strings are valid. An unknown chromosome still causes an error.

If you run the transform explicitly, later transforms see only the retained
rows. To count all records, including those with missing positions, compute
the count before linearization.

## Coordinate counting

The `offset` property allows for aligning and adjusting for different coordinate
notations: zero or one based, closed or half-open. GenomeSpy subtracts the offset
from the input position. For a one-based position, use `"offset": 1`.

Encoded intervals on a locus scale use **zero-based, half-open** coordinates.
An explicit [scale domain](scale.md#specifying-the-domain) includes both
endpoints. Positions in domain arrays start at zero. Positions in pasted
genome-browser strings start at one.

Read more about coordinates at the [UCSC Genome Browser
Blog](https://genome-blog.gi.ucsc.edu/blog/2016/12/12/the-ucsc-genome-browser-coordinate-counting-systems/).

## Examples

### Point features

Point features cover a single position on a chromosome. An example of a point
feature is a single nucleotide variant (SNV), where a nucleotide has been
replaced by another.

EXAMPLE examples/docs/genomic-data/genomic-coordinates/point-features.json height=80

### Segment features

Segment features cover a range of positions on a chromosome. They are defined by
their two end positions. An example of a segment feature is a copy number
variant (CNV), where a region of the genome has been duplicated or deleted.

EXAMPLE examples/docs/genomic-data/genomic-coordinates/segment-features.json height=80

### Synteny between assemblies

Each locus scale uses its own assembly. Each line pairs a human interval with
the corresponding mouse interval. These blocks can span gaps and local
rearrangements, so the lines cannot map individual bases between assemblies.

EXAMPLE examples/docs/grammar/mark/rule/synteny-hg38-mm39.json height=450

!!! disclaimer ""

    The 366 blocks on GRCh38 and GRCm39 reference chromosomes come from
    [Ensembl Compara release 116](https://ftp.ensembl.org/pub/release-116/mysql/ensembl_compara_116/)
    ([Dyer et al., 2025](https://doi.org/10.1093/nar/gkae1071)). The
    [dataset recipe](https://github.com/genome-spy/genomespy-dataset-recipes/tree/826d32eac6ccb06e4978d54cf70bd65aedb90c63/recipes/ensembl-human-mouse-synteny/)
    excluded one mouse scaffold and used zero-based, half-open coordinates.
