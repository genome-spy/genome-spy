# Pairwise

The `"pairwise"` transform compares equal-length vectors within each input
record. A symmetric expression determines the value for each pair.

## Parameters

SCHEMA PairwiseParams

## Example

Three sensors record measurements at the same times. The expression computes
the squared Euclidean distance using only times when both sensors have a
measurement. A pair with no shared observations gets `NaN`.

```json
{
  "data": {
    "values": [
      { "series": [[1, 2, null], [2, 4, 3], [3, null, 2]] }
    ]
  },
  "transform": [
    {
      "type": "pairwise",
      "field": "series",
      "expr": "datum.n ? datum.sxx + datum.syy - 2 * datum.sxy : NaN",
      "as": "distance"
    }
  ],
  "mark": "point"
}
```

For sensors A, B and C, the output stores each pair once in lower-triangle
row order, including the diagonal. The order is AA, BA, BB, CA, CB, CC.
Here `distance.value` contains `[0, 5, 0, 4, 2, 0]` and `distance.count`
contains `[2, 2, 3, 1, 2, 2]`.

The number of pairs grows quadratically with the number of vectors.
Limit the input to the observations of interest before comparing them.
