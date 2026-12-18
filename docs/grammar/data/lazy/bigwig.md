# BigWig

The `"bigwig"` source loads continuous signals such as coverage from BigWig
files. It fetches data for the visible region and its surroundings, adjusting
the window size and resolution as you zoom.

Each row contains `chrom` (string), `start` (integer), `end` (integer), and
`score` (number). GenomeSpy stores both raw scores and zoom-level summary means
as 32-bit floating-point numbers. Rounding can affect filters that compare a
summary score with an exact threshold.

For advanced per-sample signal views, BigWig can use
[URL templates](../multi-url.md) to load a bounded set of files and attach the
sample identifier to each returned row.

## Parameters

SCHEMA BigWigData

## Example

The visualization below shows the GC content of the human genome in 5-base windows.
When you zoom in, the resolution of the data automatically increases.

EXAMPLE examples/docs/grammar/data/lazy/bigwig-gc-content.json height=120 spechidden

!!! disclaimer ""

    The visualization uses UCSC's hg38 GC Percent in 5-base windows track,
    distributed as
    [goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/latest/hg38.gc5Base.bw).
    UCSC states that its downloadable data files and database tables are freely
    available for public and commercial use.

The data source is based on [GMOD](http://gmod.org/)'s
[bbi-js 9.3.3](https://github.com/GMOD/bbi-js/tree/v9.3.3) library.
