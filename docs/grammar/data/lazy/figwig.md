# FigWig

The `"figwig"` source reads multiple signal tracks from one
[Figwig](https://github.com/jmschrei/figwig) file. Select tracks by their
stored names or omit `tracks` to read all of them.

```json
{
  "data": {
    "lazy": { "type": "figwig", "url": "signals.fw", "tracks": ["S1", "S2"] }
  }
}
```

Each row represents a bin in one track. Its `sampleId` is the stored track
name. The `chrom`, `start` and `end` fields locate the bin, and `score` gives
its mean signal.

## Missing values and resolution

Consider a 100-base bin with ten bases scoring 10 and 90 missing values
encoded as NaN. A fast summary counts those missing values as zero, giving
a mean of **1**. A wholly missing summary bin appears as zero.
With `"mode": "exact"`, GenomeSpy reads raw values and omits NaNs, giving
a mean of **10**. Unwritten bases in a Figwig file count as zeros in both
modes.

At broad zoom levels, summaries can hide narrow peaks and exact queries can
read substantial amounts of data. At close zoom levels both modes use the
same raw queries. Statistics over a brush still depend on bin boundaries.

## Parameters

SCHEMA FigWigData

## Example

In a GenomeSpy App [sample collection](../../../sample-collections/visualizing.md),
`visibleSamples` limits the query to tracks whose names match the visible
sample IDs. The App can also read embedded track attributes as
[sample metadata](../../../sample-collections/metadata-sources.md#figwig-backend).

```json
{
  "data": {
    "lazy": {
      "type": "figwig",
      "url": "signals.fw",
      "tracks": { "expr": "visibleSamples" }
    }
  }
}
```
