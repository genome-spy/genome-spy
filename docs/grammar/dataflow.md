# Dataflow

Suppose you want to plot the lengths of genomic intervals and add labels
comparing each length with its group mean. If you hide short intervals,
should they still count toward the mean? The answer depends on where you
put the filter.

GenomeSpy connects [data sources](data/index.md), [transforms](transform/index.md)
and marks into a **dataflow graph**. Following the rows through this graph
helps you decide where to put each operation and understand what changes
when you interact with a view.

## Sharing data across views

A view starts with its own `data` or inherits its parent's transformed rows.
It applies the steps in its `transform` array in order. In a
[layered view](composition/layer.md), put calculations that all layers need
on the parent. Each layer can then transform the shared result independently.

![A parent computes interval lengths. The points layer filters the rows. The labels layer joins the same rows with group means from a side branch.](../img/dataflow-view-hierarchy.svg)

In the diagram, the parent adds a `length` field to every interval using
a [formula](transform/formula.md). Follow the blue arrows to see which rows
each layer receives. The filter in the points layer affects only the points.
The labels layer still receives every interval, including those hidden
by the filter.

The amber arrows show how the labels get their second input.
A [branch](transform/branch.md) starts a separate pipeline with the rows
from the formula. Here it [aggregates](transform/aggregate.md)
lengths by group and [publishes](transform/publish.md) the means as a named
table. The labels layer uses a [lookup](transform/lookup.md) to join each
interval with its group's mean. The original intervals remain available
alongside the summary.

## What changes during interaction?

A [parameter](parameters.md) can change the rows that reach a mark. For
example, the points layer could show intervals at least as long as a
slider's current value.

```json
{ "type": "filter", "expr": "datum.length >= minLength" }
```

When `minLength` changes, GenomeSpy runs the filter again with the new
threshold. The group means in the diagram still describe all intervals.
To have the means follow the slider, put the filter after the formula and
before the branch on the parent.

Panning and zooming can change the input itself. A [lazy source](data/lazy/index.md)
can fetch records for a new region or switch to a different resolution.
Downstream transforms then process the new records. In the
[RefSeq example](../examples/genomic-data/refseq-genes.md), you can also
see how the choice of labels changes as more space becomes available.

## Rows and columns

You write expressions in terms of rows, such as `datum.end - datum.start`.
GenomeSpy stores values by column. A formula can add a column for the result
and share the existing columns. A filter can select rows by index, so two
layers can display different subsets without copying every field.

Expanding rows can be more expensive. For example,
[flattenCigar](transform/flatten-cigar.md) produces a row for each operation
in an aligned read. The same long `cigar` string or `md` tag can now appear
on many rows. This matters particularly when a [worker](../api/worker-execution.md)
sends expanded records back to the main thread.

For implementation details, see the
[columnar dataflow README](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/data/columnar/README.md)
on GitHub.

## Field pruning

GenomeSpy can skip work on fields that later steps do not need. This is
called **field pruning**. To find out which fields a shared input must
supply, trace the requirements of each branch back toward the source.

![Blue arrows carry intervals to two layers. Amber arrows trace the fields required by each project back to the shared input, which needs start, end and name.](../img/dataflow-field-pruning.svg)

In this example, one layer draws rectangles using `start` and `end`.
The other places labels using `start` and `name`. The shared input must
supply all three fields. A filter before the split that tests `datum.score`
also needs `score`, even though neither layer displays it.

### Choosing where to keep fields

A [project](transform/project.md) explicitly changes which fields later
steps can access. Placing it on a child narrows only that child's rows.
It may leave the source reading every column. If the three fields in the
diagram are all you need, put this step first on the view that declares
the source.

```json
{ "type": "project", "fields": ["start", "end", "name"] }
```

A leading field list can let [Parquet](data/eager/arrow-and-parquet.md#parquet)
read fewer columns or [indexed VCF](data/lazy/vcf.md) skip decoding sample
calls. The exact savings depend on the [source](transform/project.md#source-pruning).
If you add the score filter after this step, include `score` in the list.

GenomeSpy can also prune fields automatically in some pipelines. For
example, when expanded alignments feed a [coverage](transform/coverage.md)
summary, GenomeSpy can skip copying unused read fields into the expanded
rows. Setting `copyFields` on `flattenCigar` explicitly restricts which
input fields survive the expansion.

### Fields used by application code

A mark's visual encodings tell only part of the story. A custom tooltip
might read a sample identifier that never appears in the plot. By default,
[reading a view's records](../api/views.md#reading-transformed-records)
returns all transformed fields. You can declare a dependency on a field
with [`encoding.retain`](mark/index.md#non-visual-channels).

```json
{ "encoding": { "retain": { "field": "_batch" } } }
```

GenomeSpy checks that `_batch` is available. Declaring it here does not add
a row to the default tooltip. If a previous transform dropped the field,
change that transform to keep it.

## Inspecting the dataflow

Open the [Inspector](../api/inspector.md) and follow a path in the
**Dataflow** panel. If a mark is empty, check the row counts and preview
the first row before and after each filter. If a field is missing, find
the last step where it was present.

At the source, compare the **Available** fields in the schema with the
**Requested** fields sent to the reader and the **Loaded** fields in its
result. For example, a Parquet file can contain dozens of columns even
when a leading project asks for only three. Moving that project to a child
can change what the reader loads while leaving the child's rows identical.
