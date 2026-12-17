# Bin

The `"bin"` transform assigns values from a numeric field to equal-width
intervals. It adds two fields to each row for the bin edges. If an output field
name already exists, the new edge replaces that field's value.

## Parameters

SCHEMA BinParams field extent maxbins step as description

## Example

The following input has a label and an amount for each row.

| label | amount |
| ----- | -----: |
| A     |    0.5 |
| B     |      2 |
| C     |      4 |
| D     |    4.5 |
| E     | `null` |

A step of `2` splits the extent `[0, 4]` into two bins.

```json
{ "type": "bin", "field": "amount", "extent": [0, 4], "step": 2 }
```

The output preserves the row order and adds `bin0` and `bin1`.

| label | amount |   bin0 |   bin1 |
| ----- | -----: | -----: | -----: |
| A     |    0.5 |      0 |      2 |
| B     |      2 |      2 |      4 |
| C     |      4 |      2 |      4 |
| D     |    4.5 | `null` | `null` |
| E     | `null` | `null` | `null` |

An interior edge belongs to the bin that starts there, so `2` starts the second
bin. The final bin includes its upper edge, so `4` belongs to it too. Nonnumeric
and nonfinite values, and values outside the rounded bin extent, get `null` for
both edges.

## Histograms

Use [Aggregate](aggregate.md) to count rows in each bin, then encode the edges
with `x` and `x2` and the count with `y` on a [Rect](../mark/rect.md) mark.
Filter rows with null edges before grouping so counts cover only assigned bins.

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
