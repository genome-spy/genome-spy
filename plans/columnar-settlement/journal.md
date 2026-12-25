# Columnar settlement measurements

Issue [#977](https://github.com/genome-spy/genome-spy/issues/977) asks whether
repeated source lookups in Core's view binding and repeated snapshot
construction in the graph materially affect settlement. The baseline is
`e6d08972a019ef0838fc1ee61f0c08566d72fdea`.

## Approach

Use headless point layers with either independent sources or a shared relation.
Disable picking so the generated identifier transform does not split the shared
relation. Stage prepacked file blocks before timing publication and one runtime
flush. Compare time and V8 allocation per batch. Check revisions, file contents
and identity as well as observer order. Keep readout state, source ownership and
graph revision semantics intact. Retain a fast path only if measurements support
it.

## Results

Run [measure.mjs](measure.mjs) from the repository root with Node 26.8.1 on
macOS arm64. Copy the file to the same path in a checkout of the baseline to
compare. The measurements below used a Node import hook to load the two original
production modules directly from the baseline commit.

```sh
node --expose-gc --min-semi-space-size=32 --max-semi-space-size=32 plans/columnar-settlement/measure.mjs
```

Each independent layer publishes one 32-row block. Shared layers read one source
publishing 32 rows per block. Timing includes source completion, graph
settlement, readout installation, notification and a synchronous runtime flush.
It excludes view construction, input staging and rendering. Values are medians
of three fresh processes per revision with the run order alternated. Each
process reports the median of nine warmed batches.

The allocation estimate uses the change in V8 used heap across a single update,
subtracting an empty probe. Each batch starts with forced collection and three
allocation probes before timing. A 32 MiB semi-space accommodates those probes
even for the stress case. These estimates include transient JS objects and
exclude native buffers and retained setup costs such as the source index.
Repeated reads of V8's cumulative allocation counter produced unstable deltas
even for an empty probe, so I discarded that method.

| Input       | Layers | Blocks per source | Baseline µs | Updated µs | Baseline bytes | Updated bytes |
| ----------- | -----: | ----------------: | ----------: | ---------: | -------------: | ------------: |
| Independent |      1 |                 1 |        1.42 |       1.39 |           9224 |          9232 |
| Independent |     32 |                 1 |       29.46 |      27.58 |         128256 |        104656 |
| Independent |    128 |                 1 |      140.36 |      79.81 |         761392 |        397384 |
| Independent |    512 |                 1 |     1355.74 |     376.58 |        6895168 |       1655496 |
| Shared      |      1 |                 4 |        1.54 |       1.30 |           8520 |          8528 |
| Shared      |     16 |                 4 |        6.68 |       4.05 |          33336 |         24648 |
| Shared      |      1 |               256 |        8.95 |       9.19 |          32256 |         32264 |
| Shared      |     16 |               256 |       54.66 |      12.60 |         190616 |         47656 |
| Shared      |      1 |              1024 |       31.76 |      31.84 |         102736 |        102736 |
| Shared      |     16 |              1024 |      187.98 |      34.31 |         682200 |        120480 |

Source lookup alone reduced the 128-source batch to about 84 µs and left 16
readers of 1024 blocks at about 196 µs. Sharing the frozen publication within
settlement improved the shared case independently. Both changes earned their
place. One-reader differences below a microsecond are too small to interpret
here. The script checks source and readout counts, revision changes, file
identity, logical row count, final row values and shared table identity. A
headless regression checks that an observer sees its sibling's new snapshot and
that old snapshots still resolve the original rows.

## Review and scope

Independent review confirmed that shared source owners still resolve to the
first live view and that disposing the final owner drops both source entries.
Only the frozen ready state is shared, keyed by publication identity for the
duration of a settlement. Validation errors, provisional status and observers
belong to each readout. A later attachment creates a new snapshot so the host
can track its loader context separately.

The source index retains one additional reference to each binding for the
lifetime of that source. The release note describes the reduction in temporary
allocations during updates. These measurements do not establish a reduction in
retained memory.
