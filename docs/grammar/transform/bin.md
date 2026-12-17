# Bin

The `"bin"` transform groups numeric values into equal-width intervals and adds
the lower and upper edges to each row. An interior edge belongs to the bin that
starts there. The final bin includes its upper edge. Nonnumeric and nonfinite
values, and values outside the rounded bin extent, get `null` for both edges.

## Parameters

SCHEMA BinParams field extent maxbins step as description

## Histograms

Use [Aggregate](aggregate.md) to count rows in each bin, then encode the edges
with `x` and `x2` and the count with `y` on a [Rect](../mark/rect.md) mark.
Filter out null edges if the input can contain values outside the bin grid.

```json
[
  { "type": "bin", "field": "amount", "maxbins": 12 },
  { "type": "filter", "expr": "isValid(datum.bin0)" },
  { "type": "aggregate", "groupby": ["bin0", "bin1"] }
]
```

For layered histograms that compare a brushed subset with the full distribution,
bin the common input before the layers split. Then filter and count within the
selected layer so both layers use the same edges.
