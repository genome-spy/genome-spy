# Investigation notes for asynchronous subgraphs

These are exploratory results against `c2e5ea71a`. The probes ran in memory.
They exercise existing code and candidate boundaries. The production worker, its
packaging and interactive rendering still need implementation and tests. See the
[implementation plan](async-subgraph-plan.md).

## Can ordinary operators run in another context?

Yes for the first two cuts. In Node 26.8, initialize the two examples through
[createHeadlessEngine](../../packages/core/src/genomeSpy/headlessBootstrap.js)
with the standard lazy-source registrations and local example fetcher. On the
host, take the accepted table entering the selected span. In a worker thread,
build a fresh [Graph](../../packages/core/src/data/columnar/graph.js) with
ordinary operator factories. For the two-operator span, bind an interval
selection using `makeSelectionTestExpression` and `compileExpression`. Send the
table once, then only brush values. Compare logical aggregate rows against the
live synchronous graph after each change.

| Workload                                                                                       | Initial | Changed brush | No matches | Restored |
| ---------------------------------------------------------------------------------------------- | ------: | ------------: | ---------: | -------: |
| [Selected count](../../examples/docs/grammar/transform/filter/selection-predicate-filter.json) |       3 |            16 |          0 |        3 |
| [Top histogram](../../examples/core/vertical-tracks/marginal-histograms.json)                  |     126 |            37 |          0 |      126 |
| Left histogram                                                                                 |     126 |            37 |          0 |      126 |

The changed intervals were x 0–6 and y −1–1 for the count, x 40–45 and y 17–19
for the histograms. Both histograms initially selected 126 rows but produced six
and five bins respectively. Their nested views both use the name `selected`.
Resolve the actual instance and field mapping before dispatch. A separate count
probe also matched with just `aggregate` in the worker and the text formula on
the host. These checks used manually chosen boundaries.

## What happens during live edits?

In the selected-count example, use the existing
[mutation API](../../packages/core/src/view/viewMutationApi.js) inside one
transaction to insert a count child under the root with an explicit scope, move
it, remove it and repeat under the same name. Both insertions read 17 rows from
the original source. Its graph node and accepted table kept their identities.
The view ID survived the move and changed on reinsertion.

During `initializeViews`, the child's scope chain was still empty. Only after
`insert()` returned did it contain the explicit scope. The API calls
`registerViewScope` after `addChildSpec`, which already binds data. Resolve
placement using live owner identity and data-parent inheritance. If a placement
rule needs a caller-supplied insertion scope, pass that metadata into planning
before binding. This probe exercised the existing synchronous mutation path. The
implementation tests must also interleave worker replies with edits.

To estimate the cost of replacing a partition, start with a settled Node graph
sorting 250,000 typed positions (`i * 7919 % 250000`) numerically and counting
them. Add a second aggregate grouping the sorted rows by 10,000-position bins.
Compare appending to the existing graph with recreating the graph from the same
in-memory table. Time construction of the change and settlement, alternating
order across five warm-up pairs and 15 measured pairs. Both paths returned the
same 25 bins. Appending took a median **2.07 ms** and preserved the original
count snapshot. Rebuilding took **5.30 ms** and republished both outputs. This
isolates graph work. It excludes view construction, source I/O and messaging.
The main reason to append is that unrelated results and in-flight loads keep
their identity.

## How expensive is the pileup boundary?

Use the
[long-read example](../../examples/core/lazy-data/na12878-ont-pileup.json) at
its initial domain with a 1400 × 850 headless layout. Route a local indexed
NA12878 HLA slice to `@gmod/bam`, read the half-open interval
`chr6 [32,581,500, 32,591,500)` and pass the 214 records to
`BamSource.publishInterval` with linearized coverage. To repeat without the
local file, fetch the same range from the example's public BAM. Check record
counts before comparing. Exclude network, initial loading and layout from
transfer timings.

Following primary edges from the BAM source yielded 84 transforms and 12
collectors, including generated operations. The outputs contained 483,563
logical row occurrences. A deletion output with 58,981 rows and an empty skips
output both referenced blocks of length 180,606. Adding physical lengths
overcounts shared storage. Nine of twelve tables threw `DataCloneError` on
direct Node cloning. Materializing two shared lazy string backings made the
tables cloneable. Collector snapshots themselves have a `readRow` method.

In headless Chrome 159, run the existing headless engine in an in-memory esbuild
module worker. Supply the BAM and index as local blobs. Alternate four sends per
representation of the same twelve tables in one message. Measure packing before
`postMessage`, then time the first access to `event.data` on the receiving page.
The last column includes sender serialization, dispatch and first access, using
time origins plus monotonic clocks in both contexts.

| Representation                                | Worker packing | Page reading message | From post start through first read |
| --------------------------------------------- | -------------: | -------------------: | ---------------------------------: |
| Structured clone after string materialization |           none |        91.5–153.8 ms |                     178.8–268.4 ms |
| Owned transferable buffers                    |   30.6–40.2 ms |           0.1–0.5 ms |                         0.6–1.2 ms |

The probe memoized references across tables, copied existing typed views and
packed large numeric arrays into Float64 storage. It used dictionary or indexed
representations for repeated labels, booleans and sparse cells. It transferred
78,423,089 buffer bytes per send, excluding cloned metadata. A related Node
probe compared sampled materialized rows after transfer. Full representation
parity and peak memory remain acceptance tests. These four trials per
representation show why raw cloning is risky. They exclude readout installation,
geometry, GPU upload and user input. They cannot establish a frame rate.

For a separate 20 kb window centered at chr6:32586620 with a 50 bp indel
threshold, the backbone, deletion, skip and insertion branches selected 494,
247, 0 and 112 rows from 206,624 CIGAR rows. Gathering selected rows before Node
V8 serialization reduced the four outputs together from about 42.5 MB to 2.67
MB. This is a serialization size comparison, not browser transfer bytes. Compare
compaction with retaining shared columns for dense selections.

## Which ideas carry over?

- [Pekko Streams](https://pekko.apache.org/docs/pekko/current/stream/stream-flows-and-basics.html#operator-fusion)
  motivates explicit boundaries around synchronous groups.
  [VegaFusion](https://vegafusion.io/about/how_it_works.html) motivates
  enumerating data and signals crossing the cut. For GenomeSpy, placement must
  also account for generated operators and host services.
- [MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/src/source/worker.ts#L191-L232)
  separates layer updates from source disposal.
  [GStreamer](https://gstreamer.freedesktop.org/documentation/application-development/advanced/pipeline-manipulation.html)
  protects live edits against in-flight data. Order structural commands, but
  supersede obsolete viewport snapshots instead of draining every request.
- [Differential Dataflow](https://timelydataflow.github.io/differential-dataflow/chapter_5/chapter_5_3.html)
  shares maintained results with later queries.
  [Incremental](https://blog.janestreet.com/introducing-incremental/) and
  [Observable](https://github.com/observablehq/runtime/blob/main/README.md)
  illustrate changing dependencies and observation lifetimes. Reuse accepted
  tables and the binding's existing owner sets. No new incremental row algebra
  is needed.
- [React Suspense](https://react.dev/reference/react/Suspense) illustrates
  retaining visible content and presenting related updates together. GenomeSpy
  must also keep picking and genomic coverage consistent.
- [JBrowse's embedding experience](https://github.com/GMOD/jbrowse-components/blob/v5.0.0-rc.2/packages/product-core/src/pluginInput.ts#L40-L62)
  motivates an opt-in host factory and separate entry. The in-memory Chrome
  probe used a blob URL for isolation. It says nothing about packaged URLs,
  chunk loading or production CSP.
