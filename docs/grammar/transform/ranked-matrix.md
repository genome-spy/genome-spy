# RankedMatrix

The `"rankedMatrix"` transform lays out a symmetric matrix along a continuous
x axis. It gives closely spaced observations distinct cells in rank order.
As the domain changes, cells near the edges narrow and leave the view.

## Parameters

SCHEMA RankedMatrixParams

## Example

The three sensors A, B and C have positions 10, 20 and 85. Their precomputed
distances are in lower-triangle row order, including the diagonal, so the
six values correspond to AA, BA, BB, CA, CB and CC. Set the x domain
explicitly so the transform can select the visible observations.

```json
{
  "data": {
    "values": [
      {
        "start": 0,
        "end": 100,
        "positions": [10, 20, 85],
        "sensors": ["A", "B", "C"],
        "matrix": { "distance": [0, 5, 0, 4, 2, 0] }
      }
    ]
  },
  "transform": [
    { "type": "rankedMatrix", "field": "matrix", "labels": "sensors" }
  ],
  "projection": { "type": "triangle", "direction": "down" },
  "mark": "raster",
  "encoding": {
    "x": {
      "dimension": "column",
      "type": "quantitative",
      "scale": { "domain": [0, 100], "zoom": true }
    },
    "y": { "dimension": "row", "type": "quantitative" },
    "color": {
      "field": "distance",
      "type": "quantitative",
      "scale": { "domain": [0, 5], "range": ["#e6f4f2", "#006461"] }
    }
  }
}
```

## Output

Each numeric array becomes a field in the output
[raster tiles](../mark/raster.md#tile-format). Nonfinite values are missing.
The reserved field `cell` holds the row-major index within a tile. The tile
provides column labels in `names`, source coordinates in `positions`, row
labels in `rowNames` and the column count in `size`. Filter to tiles where
`datum.diagonal` is true to get one copy of each visible observation for
an aligned track.
