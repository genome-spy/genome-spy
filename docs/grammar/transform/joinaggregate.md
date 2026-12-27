# Join Aggregate

The `joinaggregate` transform adds group statistics to every input row. It is
shorthand for an unsorted [`window`](window.md) with `frame: [null, null]` and
uses the same `groupby`, `fields`, and `as` options.

Within each facet, rows in the same group contribute to the same statistic
across [all input files](window.md#batches). For example, use
`"groupby": ["sample"]` to calculate a separate total for each sample.

## Parameters

SCHEMA JoinAggregateParams ops
