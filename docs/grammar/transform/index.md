# Data transformation

With transforms, you can build a pipeline that modifies the data before rows are
mapped to mark instances. In an abstract sense, a transformation inputs a list
of rows and outputs a list of new rows that may be filtered, modified, or
generated from the original rows.

GenomeSpy runs its Vega-inspired transform grammar on its own **columnar
dataflow engine**. A filter can select rows by index and share the original
columns, while a formula can add a derived column and reuse the others.

Data sources and transforms form a directed acyclic graph. A view can define
its own data source or inherit data from its parent. In a
[`layer`](../composition/layer.md), for example, child views can inherit the
same transformed data and apply different transforms.

The [`"branch"`](branch.md) declaration adds a side pipeline within a view. It
can prepare a summary without changing the main rows. The
[`"values"`](values.md) transform publishes a field as a read-only array
parameter, for example to derive scale gaps from metadata or publish counts
calculated with [`"aggregate"`](aggregate.md). The [`"publish"`](publish.md)
transform makes a table available to other pipelines as named data.

A transform can read multiple inputs. In the figure, the parent view
publishes a summary table from its side pipeline. The right child uses
[`"lookup"`](lookup.md) to join the inherited data with the summary.

![Dataflow graph with two child views and a parent branch feeding a child's lookup transform.](../../img/dataflow-view-hierarchy.svg)

!!! warning "Departure from Vega-Lite"

    The notation of transforms is different from Vega-Lite to enable more
    straghtforward addition of new operations. Each transform has to be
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

## Debugging the Data Flow

Complex visualizations may involve multiple data sources and transformations,
which can make it difficult to understand the data flow, particularly when no
rows appear to pass through the flow. The GenomeSpy Inspector's Dataflow panel
shows the structure of the data flow and allows you to inspect the parameters of
each node, the number of propagated rows, and a preview of the first row that
passes through the node. See
[Inspector](../../api/inspector.md) for the available App, Playground, and Core
embed integrations.
