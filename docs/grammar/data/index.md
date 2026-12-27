---
title: Genomic Data Input and File Formats
---

# Data Input

A view's `data` property supplies the records it displays. For example, this
fragment loads a table from a file. Each row becomes a record, and the column
headers give the field names you can use in encodings and transforms.

```json
{ "data": { "url": "samples.tsv" } }
```

Every row in an input table must have the same top-level fields. In JSON,
keep the field and use `null` for a missing value.
[Different files](../dataflow.md#multiple-files) can have different columns.

In a [composed view](../composition/index.md), children inherit the parent's
data, including the results of its [transforms](../transform/index.md). A
child can apply more transforms or supply its own `data` to replace that input.
See [Dataflow](../dataflow.md) for how views share data and how GenomeSpy
decides which fields to load.

## Choose a source

An [eager source](eager/index.md) supplies a dataset independently of the visible
region. It can still respond to changes, for example by reloading a URL when a
parameter changes. A [lazy source](lazy/index.md) uses the view's scales to
select or generate records. For example, zooming into a signal track can fetch
higher-resolution values.

| What you want to display | Where to start |
| --- | --- |
| Rows in the specification or supplied by an application | [Inline data](eager/index.md#inline-data) or [named data](eager/index.md#named-data) |
| A table from a file | [CSV, TSV or JSON](eager/loading-and-parsing.md#tabular-formats) or [Arrow and Parquet](eager/arrow-and-parquet.md) |
| A series of numbers | [Sequence generator](eager/index.md#sequence-generator) |
| Intervals and annotations | [BED](eager/genomic-formats.md#bed) for the whole file or [BigBed](lazy/bigbed.md) for a region |
| A genomic signal | [WIG](eager/genomic-formats.md#wig) for the whole file or [BigWig](lazy/bigwig.md) for zoom-dependent detail |
| One record per sequence | [FASTA](eager/genomic-formats.md#fasta) |
| Reference bases around a locus | [Indexed FASTA or UCSC 2bit](lazy/sequence.md) |
| Aligned reads | [BAM](lazy/read-alignments.md) |
| A contact matrix | [Juicer or HiGlass](lazy/hi-c.md) |
| Custom ticks or group outlines | [Axis and scale data](lazy/axis-and-scale.md) |
| One file per sample | [URL templates and multiple files](multi-url.md) |

Choose a reader that matches the file you have. For example, switching a BED
track to BigBed requires a BigBed file. For the full lists, see
[eager file formats](eager/index.md#additional-formats) and
[lazy data sources](lazy/index.md#data-sources).
