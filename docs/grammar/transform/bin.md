# Bin

The `"bin"` transform assigns values from a numeric field to equal-width
intervals. It adds two fields to each row for the bin edges. If an output field
name already exists, the new edge replaces that field's value.

## Parameters

SCHEMA BinParams field extent maxbins step as description

`extent`, `step`, and `maxbins` accept
[expression references](../expressions.md). For example,
`"step": { "expr": "binWidth" }` lets a parameter control the bin width. When
that parameter changes, the transform recomputes the edges for its current input
rows.

When `extent` reads `domain('x')`, use a scale whose domain comes from fixed
bounds or unbinned data. If the scale infers its domain from the bin edges, the
domain and extent depend on each other, and the histogram can silently
undercount. Omit `extent` to bin all finite input values.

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

This histogram groups penguin beak lengths into 2 mm bins. A filter removes rows
with null edges before [Aggregate](aggregate.md) counts the rows in each bin.
The [Rect](../mark/rect.md) mark uses `x` and `x2` for the edges and `y` for the
count.

EXAMPLE examples/docs/grammar/transform/bin/penguin-histogram.json height=220

!!! disclaimer ""

    Data from [Palmer Penguins](https://allisonhorst.github.io/palmerpenguins/), collected by Kristen Gorman and Palmer Station Antarctica LTER (CC0), via `vega-datasets`. Records with missing beak lengths are excluded.

For layered histograms that compare a brushed subset with the full distribution,
bin the common input before the layers split. Then filter and count within the
selected layer so both layers use the same edges.
