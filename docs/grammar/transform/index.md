# Data transformation

A view's `transform` array lists the steps to apply to its data in order.
Each step takes the rows from the previous step and can filter rows, add
fields, or produce new rows. For example, a [formula](formula.md) can
calculate the length of each interval and a [filter](filter.md) can then
select intervals by length.

See [Dataflow](../dataflow.md) for how views share transformed data, how
changes propagate, and how to inspect intermediate results.

!!! warning "Departure from Vega-Lite"

    The notation of transforms is different from Vega-Lite to enable more
    straightforward addition of new operations. Each transform has to be
    specified using an explicit `type` property like in the lower-level
    [Vega](https://vega.github.io/vega/docs/transforms/) visualization grammar.
    Thus, the transform type is not inferred from the presence of
    transform-specific properties.

## Example

The following example uses the [`"filter"`](filter.md) transform to retain
only the rows that match the predicate [expression](../expressions.md).

```json
{
  ...,
  "data": { ... },
  "transform": [
    {
      "type": "filter",
      "expr": "datum.end - datum.start < 5000"
    }
  ],
  ...
}
```
