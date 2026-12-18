# VCF

The tabix-based `"vcf"` source retrieves variants in the visible genomic region
from bgzip-compressed, tabix-indexed [VCF files](https://samtools.github.io/hts-specs/VCFv4.3.pdf).

!!! warning "Breaking changes to VCF sample calls expected in GenomeSpy 2.0"

    In GenomeSpy 1.x, `SAMPLES` is an object keyed by sample ID. You can read
    a known sample's genotype with `SAMPLES.sample1.GT`, but
    [`flatten`](../../transform/flatten.md) cannot expand the object directly
    into one row per sample for a genotype matrix. Specifications that read
    `SAMPLES` may need updating in 2.0. See
    [issue #812](https://github.com/genome-spy/genome-spy/issues/812).

Rows follow the `Variant` object format from GMOD's
[vcf-js 7.0.9](https://github.com/GMOD/vcf-js/tree/v7.0.9) library, with fields
such as `CHROM`, `POS`, `ID`, `REF`, `ALT`, `QUAL`, `FILTER`, and `INFO`.

GenomeSpy materializes sample values in `SAMPLES` and omits `GENOTYPES`.
With an explicit field list in a [leading `project`](../../transform/project.md#source-pruning),
GenomeSpy skips building `SAMPLES` if the projection omits it. Include
`SAMPLES` or a path such as `SAMPLES.sample1.GT` when the view needs per-sample
values.

For partitioned VCF files, see [URL templates and multiple files](../multi-url.md#indexed-files).

Small VCF files that do not need indexed region queries can also be loaded
directly with the eager [`url` data source](../eager/genomic-formats.md#vcf).

## Parameters

SCHEMA VcfData

## Example

The visualization below shows ClinVar variants loaded from a tabix-indexed VCF
file and reshaped for a small-variant classification track. For a fuller
explanation of the track, see [ClinVar Small-Variant Classifications](../../../examples/genomic-data/clinvar-variants.md).

EXAMPLE examples/docs/examples/genomic-data/clinvar-variants.json height=130 spechidden

!!! disclaimer ""

    The visualization uses a mirrored copy of the ClinVar GRCh38 VCF release
    from NCBI's
    [ClinVar FTP downloads](https://www.ncbi.nlm.nih.gov/clinvar/docs/maintenance_use/).
    ClinVar asks that redistributed data be attributed to ClinVar as the data
    source.
