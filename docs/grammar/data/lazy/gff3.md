# GFF3

The tabix-based `"gff3"` source enables the retrieval of hierarchical data, such
as genomic annotations stored in GFF3 files. GenomeSpy currently exposes the
[gff-nostream 3.0.11 object
format](https://github.com/GMOD/gff-nostream/blob/v3.0.11/README.md#object-format)
directly. This parser-defined format will remain in GenomeSpy 1.x and will be
replaced by a standardized row format in GenomeSpy 2.0. The
[flatten](../../transform/flatten.md) and [project](../../transform/project.md)
transforms are useful when extracting child features and attributes from the
hierarchical data structure. See the visualization below.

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
