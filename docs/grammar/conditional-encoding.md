# Conditional Encoding

Conditional encoding changes a visual channel when a [selection
parameter](./parameters.md#selection-parameters) matches a row. The channel's
own definition is the fallback:

```json
{
  "encoding": {
    "color": {
      "condition": { "param": "brush", "value": "#3a86ff" },
      "value": "#d9d9d9"
    }
  }
}
```

Conditional encoding works with `color`, `opacity`, `size`, `shape`, and other
visual channels. Point selections suit clicks and hovering:

EXAMPLE examples/docs/grammar/parameters/point-selection.json height=250

## Empty Selections

An empty selection matches every row by default. Add `"empty": false` to a
condition when its style should apply only after a selection, for example:

```json
{ "param": "select", "empty": false, "value": 2 }
```

## Combining Selections

Use `test` to combine selections with nested `and`, `or`, and `not`. Each leaf
can set its own `empty` policy:

```json
{
  "test": {
    "or": [
      { "param": "hover", "empty": false },
      { "and": [{ "param": "sourceBrush" }, { "param": "targetBrush" }] }
    ]
  },
  "value": "#3a86ff"
}
```

A leaf's `empty` defaults to `true` and is evaluated before the Boolean
operators. A single `"test": { "param": "brush" }` is equivalent to the direct
`"param": "brush"` condition.

A two-axis brush is empty until both intervals are active. Declare a one-axis
brush to select on one axis.

For a simple union, use `param.or` inside `test`:

```json
{
  "test": { "param": { "or": ["select", "brush"] }, "empty": true },
  "value": "#3a86ff"
}
```

The union matches rows in any active selection. With `empty: true` (the
default), it also matches every row while all selections are empty. Set
`empty: false` inside `test` to keep the fallback in that case.

## Reusing Tests in a Unit View

When several channels use the same test, define it once in the unit view's
`predicates` and refer to it from each condition, including `order`:

```json
{
  "mark": "point",
  "predicates": {
    "highlighted": {
      "or": [
        { "param": "hover", "empty": false },
        { "param": "brush", "empty": false }
      ]
    }
  },
  "encoding": {
    "fillOpacity": {
      "condition": { "test": { "ref": "highlighted" }, "value": 1 },
      "value": 0.2
    },
    "order": {
      "condition": { "test": { "ref": "highlighted" }, "value": 1 },
      "value": 0
    }
  }
}
```

Each consuming unit must define names referenced by its encodings, including
inherited encodings. Selection parameters and projected channels resolve in
that unit. Named predicates cannot refer to other named predicates.

## Matching Categories Across Views

A category selection declared with `select.encodings: ["color"]` tests the
consuming view's color input by default. Views can use different field names
for the same category concept without an explicit mapping. To read that
concept from another categorical channel, map the stored component to the
consumer input:

```json
{ "param": "activation_states", "project": { "color": "shape" }, "value": 1 }
```

Here shape must encode activation state. `project` only chooses the input to
compare; it does not convert rendered colors into shapes or change stored
membership. Comparing activation states to unrelated cell-type labels does not
join the concepts. Use two named selections with `test.and` for their intersection.

Categorical positional channels work the same way. For a selection declared with
`select.encodings: ["x"]` on a band scale, `"project": {"x": "shape"}` links
the selected x categories to shapes in another plot. Likewise, categories selected
through color can be tested against a categorical y input with
`"project": {"color": "y"}`.

To highlight scatterplot points by a category selected on a bar chart's x axis,
project directly onto the field in the scatterplot's data.

```json
{ "param": "hoveredCellType", "project": { "x": { "field": "cell_type" } } }
```

Field targets are available for marks other than rasters. Channel targets must
encode a nominal or ordinal field with a discrete scale.
For conditional encodings, membership uses the field even when a constant value
is displayed. Identity uses raw typed values, independently of scale domains,
palettes, and shape codes. These rules also apply to conditional order and
named/logical predicates.

## Testing Different Link Endpoints

An interval normally tests the matching positional channel and, on ranged
marks, its second endpoint according to the mark's hit-test mode. Use
`"project": { "x": "x2" }` to test the selected x interval against `x2` alone.
Predicates may test the same selection against different endpoints.

`project` is a GenomeSpy extension. For an endpoint target, use an unconditional
field encoding on the same axis and of the same type. Quantitative, index, and
locus types are supported. An explicit projection must map every component of
the selection.

In this example, the upper brush tests each link's `x2` (target), and the
lower brush tests `x` (source). Links keep their color when they match both;
an empty brush leaves its endpoint unconstrained.

EXAMPLE examples/docs/grammar/conditional-encoding/endpoint-brushes.json height=200 spechidden

For endpoint brushes, hover, and several conditional channels, see the
[PISA Squid Plot](../examples/genomic-data/bpreveal-pisa-squid.md).

## Linking Different Embeddings

Use `"project": "source"` to test the coordinate fields of a quantitative
positional brush in another view. The brush must be declared in one unit view,
with an unconditional field encoding on each selected axis. Each receiving view
needs those fields in its data. Cells with missing or nonnumeric values fall
outside an active brush.

To name the tested fields explicitly, use
`"project": { "x": { "field": "rnaX" }, "y": { "field": "rnaY" } }`. Field
projections are available for marks other than rasters.

Declare both brush parameters in a common ancestor and use `"push": "outer"`
on the view that owns each brush. Combine them with `test.and` to highlight the
same cells across both views. Drag in either plot in the synthetic example. With
both brushes active, cells keep their color when they fall inside both
rectangles. Clearing either brush leaves the other in effect.

If you replace a brush view with one that uses different coordinate fields,
recreate its receiving views so they pick up the new mapping.

EXAMPLE examples/docs/grammar/conditional-encoding/paired-scatterplots.json height=260

## Raster Cells

Color and opacity conditions with value branches are evaluated for each
[raster](mark/raster.md) cell. An encoded field and its scale supply the
fallback for the channel that reads the field. A positional interval tests
overlap with the cell's data-space bounds, and a gradient interval tests its raw
color value. Layer two aligned rasters with opposite opacity conditions to
reveal a comparison dataset inside a brush.

## Multiple Conditions

Conditions in an array are tested in order. The channel's main definition is
the final fallback:

```json
{
  "condition": [
    { "param": "select", "empty": false, "value": 2 },
    { "param": "highlight", "empty": false, "value": 1 }
  ],
  "value": 0
}
```

## See Also

- [Marks](./mark/index.md#visual-encoding) for the general encoding model
- [Parameters](./parameters.md) for defining selection and input-bound params
