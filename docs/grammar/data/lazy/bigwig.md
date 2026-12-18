# BigWig

The `"bigwig"` source reads a continuous signal such as coverage from a
BigWig file. The file contains its own index.

```json
{ "data": { "lazy": { "type": "bigwig", "url": "signal.bw" } } }
```

Each row describes a zero-based, half-open interval on `chrom` from `start`
to `end`. Bind these positions to `x` and `x2` and the numeric `score` to
`y` for a signal track.

## Resolution and scores

At a broad zoom level, `score` can be the mean over the bases with data in
a summary interval. Zoom in to see finer intervals and eventually the raw
scores. A narrow peak can disappear in a mean. GenomeSpy stores both raw
and summary scores as 32-bit floating-point numbers, so rounding can affect
filters near a threshold.

For one BigWig per sample, [URL templates](../multi-url.md#lazy-bigwig-files)
can attach a sample ID to each row. For multiple tracks stored in a single
file, see [FigWig](figwig.md).

## Parameters

SCHEMA BigWigData

## Example

The height of each rectangle shows GC content as a percentage. Zoom into a
chromosome to see the signal resolve into finer intervals, down to the
original five-base windows.

EXAMPLE examples/docs/grammar/data/lazy/bigwig-gc-content.json height=120 spechidden

!!! disclaimer ""

    The visualization uses UCSC's hg38 GC Percent in 5-base windows track,
    distributed as
    [goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use.
