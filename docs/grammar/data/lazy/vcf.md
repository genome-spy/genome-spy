# VCF

The `"vcf"` source retrieves variants in the visible region from a
bgzip-compressed, Tabix-indexed VCF. To read a whole file without an index,
see [eager VCF](../eager/genomic-formats.md#vcf).

!!! warning "Breaking changes to VCF sample calls expected in GenomeSpy 2.0"

    In GenomeSpy 1.x, `SAMPLES` is an object keyed by sample ID. You can read
    a known sample's genotype with `SAMPLES.TUMOR.GT[0]`, but
    [`flatten`](../../transform/flatten.md) cannot expand the object directly
    into one row per sample for a genotype matrix. Specifications that read
    `SAMPLES` may need updating in 2.0. See
    [issue #812](https://github.com/genome-spy/genome-spy/issues/812).

```json
{ "data": { "lazy": { "type": "vcf", "url": "variants.vcf.gz" } } }
```

GenomeSpy looks for `variants.vcf.gz.tbi`. Set `indexUrl` for a different
location. For partitioned files, see [index URL templates](../multi-url.md#indexed-files).

## Returned fields

Each row represents one variant record. GenomeSpy uses the field names from
[vcf-js](https://github.com/GMOD/vcf-js), including `CHROM`, `POS`, `ID`,
`REF`, `ALT`, `QUAL`, `FILTER` and `INFO`. For a point at the variant's
one-based `POS`, set [`offset`](../../genomic-coordinates.md#coordinate-counting)
to 1.

```json
{
  "encoding": {
    "x": { "type": "locus", "chrom": "CHROM", "pos": "POS", "offset": 1 }
  }
}
```

GenomeSpy exposes sample calls in `SAMPLES` and omits `GENOTYPES`.
Each sample ID points to its FORMAT fields. For example, the first value
in `SAMPLES.TUMOR.GT` could be `"0/1"`.

With an explicit field list in a
[leading `project`](../../transform/project.md#source-pruning), the indexed
reader can skip decoding sample calls. Include `SAMPLES` or the required
path, such as `SAMPLES.TUMOR.GT`, to retain them.

## Parameters

SCHEMA VcfData

## Example

In the [ClinVar track](../../../examples/genomic-data/clinvar-variants.md),
horizontal position comes from `CHROM` and `POS`. The track derives the
classification shown by color and vertical position from `INFO.CLNSIG`.

EXAMPLE examples/docs/examples/genomic-data/clinvar-variants.json height=130 spechidden

!!! disclaimer ""

    The visualization uses a mirrored copy of the ClinVar GRCh38 VCF release
    from NCBI's
    [ClinVar FTP downloads](https://www.ncbi.nlm.nih.gov/clinvar/docs/maintenance_use/).
    ClinVar asks that redistributed data be attributed to ClinVar as the data
    source.
