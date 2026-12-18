# GFF3

The `"gff3"` source loads genomic annotations from bgzip-compressed,
Tabix-indexed GFF3 files for the visible region.

!!! warning "Breaking changes to GFF3 records expected in GenomeSpy 2.0"

    In GenomeSpy 1.x, each feature is an array of records, and
    `child_features` contains nested arrays. Flattening the hierarchy can
    produce several rows for the same exon, so overlapping marks can hide
    duplicates. Before counting exons, check whether you want each distinct
    exon or each occurrence within a transcript.
    Specifications that depend on this nesting or the current field names
    may need updating in 2.0. See
    [issue #460](https://github.com/genome-spy/genome-spy/issues/460).

GenomeSpy exposes the
[gff-nostream 3.0.11 object
format](https://github.com/GMOD/gff-nostream/blob/v3.0.11/README.md#object-format)
directly. The example below uses [`flatten`](../../transform/flatten.md)
to expand `child_features` and [`project`](../../transform/project.md) to
select fields such as `seq_id`, `start`, and `end` from each child.

## Parameters

SCHEMA Gff3Data

## Example

The visualization below loads the human (GRCh38.p13)
[GENCODE](https://www.gencodegenes.org/) v43 annotation dataset from a
tabix-indexed GFF3 file. For a fuller explanation of the track, see [GENCODE
Gene Annotations from GFF3](../../../examples/genomic-data/gencode-gff3-gene-annotations.md).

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
