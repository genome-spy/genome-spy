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

```json
{ "data": { "lazy": { "type": "gff3", "url": "genes.gff3.gz" } } }
```

GenomeSpy looks for `genes.gff3.gz.tbi`. Set `indexUrl` for a different
location. For partitioned annotations, see [index URL templates](../multi-url.md#indexed-files).

## From genes to exons

GenomeSpy 1.x exposes the [gff-nostream 3.x feature structure](https://github.com/GMOD/gff-nostream/blob/v3.0.11/README.md#object-format).
A feature can span several lines. Each line has fields such as `seq_id`,
`type`, `start`, `end`, `strand` and `attributes`.

The [GENCODE track](../../../examples/genomic-data/gencode-gff3-gene-annotations.md)
keeps the transcript and its children on the same lane.

1. Apply [`flatten`](../../transform/flatten.md) without `fields` to get
   one row per top-level feature line. Save `attributes.gene_name` before
   descending into the transcripts.
2. Flatten `child_features` once to separate the child features and again
   to extract their lines. The example names each resulting record
   `child_feature`.
3. [Project](../../transform/project.md) the transcript fields, including
   `child_feature.seq_id`, `child_feature.start` and `child_feature.end`.
   Keep the gene name and the next level of children. Use
   [`pileup`](../../transform/pileup.md) to assign each transcript a lane.
4. In the exon layer, expand the next level the same way. Keep the transcript
   lane and filter by feature type to draw exons, coding regions and UTRs.

GFF3 coordinates are one-based and closed. To encode a
[zero-based, half-open interval](../../genomic-coordinates.md#coordinate-counting),
subtract one from the start only. After projecting the fields above, use
these encodings.

```json
{
  "encoding": {
    "x": { "type": "locus", "chrom": "seq_id", "pos": "start", "offset": 1 },
    "x2": { "chrom": "seq_id", "pos": "end" }
  }
}
```

## Parameters

SCHEMA Gff3Data

## Example

Follow a transcript across its lane to see how its child features align
with the transcript body. The track uses human GENCODE v43 (GRCh38.p13).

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
