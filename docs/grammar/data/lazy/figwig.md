# FigWig

The `"figwig"` source reads multiple signal tracks from one
[Figwig](https://github.com/jmschrei/figwig) file. Select tracks by their stored
names or omit `tracks` to read all of them.

```json
{
  "data": {
    "lazy": { "type": "figwig", "url": "signals.fw", "tracks": ["S1", "S2"] }
  }
}
```

Each row represents a bin in one track. Its `sampleId` is the stored track name.
The `chrom`, `start` and `end` fields locate the bin, and `score` gives its mean
signal.

## View indexes

An optional FigWig view index lets fast mode omit missing values when zoomed
out. To generate an index with Python Figwig 0.4.0, use a file written in
position order with at most 64 tracks per group. Run
`figwig view-index signals.fw` and supply the resulting file as `indexUrl`.

```json
{
  "data": {
    "lazy": {
      "type": "figwig",
      "url": "signals.fw",
      "indexUrl": "signals.fw.fwi"
    }
  }
}
```

GenomeSpy only requests an index when you supply `indexUrl`. A stale header or
unsupported index version leaves the original file's summaries in use. A failed
index request or corrupt index causes a loading error.

## Missing values and resolution

Consider a bin where 10% of bases score 10 and the rest are NaNs.

| Query                            | Mean     | Bin containing only NaNs |
| -------------------------------- | -------- | ------------------------ |
| Fast, embedded summary           | 1        | Zero                     |
| Fast, view index                 | About 10 | Omitted                  |
| Raw values, including exact mode | 10       | Omitted                  |

View summaries combine rounded sums and exact counts of valid bases, so regions
with less coverage contribute proportionally less to the mean. Unwritten bases
count as zeros in all modes.

At broad zoom levels, summaries can hide narrow peaks and exact queries can read
substantial amounts of data. At close zoom levels both modes use the same raw
queries. Statistics over a brush still depend on bin boundaries.

## Parameters

SCHEMA FigWigData

## Example

In a GenomeSpy App
[sample collection](../../../sample-collections/visualizing.md),
`visibleSamples` limits the query to tracks whose names match the visible sample
IDs. The App can also read embedded track attributes as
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
