# Aggregate

The `"aggregate"` transform summarizes data fields using aggregate functions
such as `"sum"`, `"median"`, `"q1"`, or `"max"`. The data can be grouped by
one or more fields, which results in a list of objects with the grouped fields
and the aggregate values.

## Parameters

SCHEMA AggregateParams

### Available aggregate functions

Aggregate functions are applied to the data fields in each group.

- `"values"` returns an array for each field in each group, preserving input
  order, duplicates, and `null`s.
- [`"pearsonRMatrix"` and `"pearsonR2Matrix"`](#correlation-matrices) compute
  signed and squared Pearson correlations between vectors in a group.
- `"count"`: Count the number of rows in each group.
- `"valid"`: Count the number of non-null and non-NaN values.
- `"sum"`: Sum the values.
- `"min"`: Find the minimum value.
- `"max"`: Find the maximum value.
- `"mean"`: Calculate the mean value.
- `"q1"`: Calculate the first quartile.
- `"median"`: Calculate the median value.
- `"q3"`: Calculate the third quartile.
- `"variance"`: Calculate the variance.

## Example

Given the following data:

| x      | y   |
| ------ | --- |
| first  | 123 |
| first  | 456 |
| second | 789 |

... and configuration:

```json
{
  "type": "aggregate",
  "groupby": ["x"]
}
```

A new list of rows is created:

| x      | count |
| ------ | ----- |
| first  | 2     |
| second | 1     |

With empty input, an aggregation without `groupby` still produces one summary
row (`{ "count": 0 }` for the default count aggregation). Grouped aggregation
produces no rows.

### Calculating min and max

EXAMPLE examples/docs/grammar/transform/aggregate/aggregate-min-max.json height=152

### Building boxplot statistics

This boxplot shows body mass by species in the
[Palmer Penguins dataset](https://allisonhorst.github.io/palmerpenguins/). A
[`"window"`](window.md) with `frame: [null, null]` adds the quartiles and median
from all measured body masses in each species to every row.

The interquartile range (IQR) is the distance from Q1 to Q3. The fences extend
below Q1 and above Q3 by 1.5 × IQR. The `"aggregate"` transform finds the smallest
and largest observations within those fences for the whiskers. The outlier layer
draws each observation outside the fences as a point.

EXAMPLE examples/docs/grammar/transform/aggregate/aggregate-boxplot.json height=250 spechidden

### Correlation matrices

Each row can hold a vector of measurements taken at the same times or from the
same samples. For example, three sensors record these readings in one room.

| sensor | readings       |
| ------ | -------------- |
| A      | `[1, 2, 3]`    |
| B      | `[3, 1, 2]`    |
| C      | `[3, null, 1]` |

Collecting the sensor labels in the same step keeps them in matrix order.

```json
{
  "type": "aggregate",
  "groupby": ["room"],
  "fields": ["sensor", "readings"],
  "ops": ["values", "pearsonRMatrix"],
  "as": ["labels", "correlation"]
}
```

For labels A, B and C, the packed lower triangle stores pairs in the order AA,
BA, BB, CA, CB, CC. The result has two arrays.

- `correlation.value` contains `[1, -0.5, 1, -1, 1, 1]`. To get squared
  correlations (r²), use `"pearsonR2Matrix"` instead.
- `correlation.count` contains `[3, 3, 3, 2, 2, 2]`. Each pair uses only the
  times when both sensors have a finite reading.

Vectors in a group must have equal lengths. Numeric strings are accepted. Nulls,
blank strings and nonnumeric or nonfinite readings are skipped. A pair with
fewer than two shared readings or no variation in either sensor among those
readings gets `NaN`.

For a group of `n` vectors, each output array holds `n × (n + 1) / 2` entries.
Doubling the group size roughly quadruples the output size and computation
time. Doubling the vector length also doubles the work per pair. For large
datasets, filter the rows or load a smaller data window before aggregating.

If each row holds a single reading, first [sort](collect.md) by time and collect
each sensor's readings. Include one row per sensor at every time, using an
explicit `null` for a missing reading so later readings stay aligned. Run the
matrix step above on the result.

```json
[
  { "type": "collect", "sort": { "field": "time" } },
  {
    "type": "aggregate",
    "groupby": ["room", "sensor"],
    "fields": ["reading"],
    "ops": ["values"],
    "as": ["readings"]
  }
]
```
