# Columnar restart journal

## 2026-11-26

### Milestone 1 baseline

The isolated graph landed in `dd9c18559`. The Node fixture produced facet totals
of `18, 10`, then `12, 10` after a cutoff change, then `18, 15` after a gain
change. The graph tests distinguished a failed child from a failed shared
prefix. They also covered source withdrawal, derived-side replacement, and
branch disposal. Twelve focused tests and both workspace type checks passed.

The worktree initially lacked the local workspace links and Core's pinned nested
`vega-util` package. Node found the ancestor installation, which used another
`vega-util` version at its root. Restoring the pinned dependency for this
checkout made the compiler fixture and its type check use the intended version.
The engine's production type check stays independent of Core's source tree.

### Produced outputs

The first milestone 2 fixture builds a fork over annotations. One path publishes
a named table for Lookup. The other sorts annotations and publishes ordered
labels as a value consumed by a Formula. Both consumers see newly accepted
outputs in the same settlement. An annotation score change refreshes Lookup
while the equal label array keeps its publication revision. An invalid label
fails the value producer. Formula can still use the last accepted label array,
even when its own input is replaced in that pass.

The fork is visible in the graph as two transforms attached to the same
relation. Value outputs needed their own publication state because the producer
can fail while the prior value remains usable. This distinction also gives the
host a place to observe a failed producer with no row collector. The settlement
fixture now reads the changed collector and value maps separately.

Collect sorts logical row positions and carries file identity into the new
order. It shares the underlying column buffers. Interleaved files can produce
many short runs, which is a useful case for the later paired measurements.

App's `sampleCount` follows from group membership, including members with no
rows in the input. The merge can carry it with the facet and let App bind the
existing expression name from the facet. This avoids restoring a passive
parameter by mutating the host for each batch. The test belongs with the App
regrouping port.

### Nested columns

The nested fixture passed with both ordinary arrays and packed lists of structs.
It checks selected parent order, a shorter parallel list, child index output,
and readback of the original snapshot. A packed GFF3-shaped fixture reaches a
shared child through two different parents after root and named Flatten. Nested
field readers can borrow aligned struct children. Materializing a record stays
an explicit read or a whole-record expression operation.

### Isolated transform inventory

The Node suites exercise the remaining transform families through the same
engine and check representative results against the pinned row executor. The
regroup case uses two groups of different sizes and includes a member with no
intervals. The denominator follows the merged facet when the group memberships
change. Layout operators consume scoped geometry and text metrics through
explicit bindings. They produce target placement for the host to display.

A differential run caught a missing quality field on a later alignment record.
Core's cached cloner took its output shape from the first record in the file, so
the later output had an own `qual: undefined` field. The columnar alignment
stages now retain that file shape. A separate axis-label fixture initially
expected one of two overlapping endpoint labels to disappear. The row policy
retains endpoints. The fixture now exercises the actual priority rule by
checking that a generated label yields to an overlapping explicit label.

The first layout type check pulled Core renderer classes into the engine via
scale type imports. Structural layout geometry types narrowed the binding
without importing the renderer at runtime or type-checking it from the engine.

### Paired benchmark baseline

The row source matches `d9c18e8fa`. The candidate is the isolated inventory in
this branch. The run used an Apple M5 on arm64 macOS, Node `v26.8.1`, seed
`20261126`, three warmups, and eleven alternating trials. Output equality was
checked outside the timers. Regrouping on the row arm uses the pinned App merge
algorithm before Core's row transform chain. The inputs are synthetic.

| Workload                  | Phase                     | Row median (min–max) ms | Column median (min–max) ms |
| ------------------------- | ------------------------- | ----------------------: | -------------------------: |
| 18,000 signals, 32 groups | Prepared execution        |     1.183 (1.084–1.724) |        1.649 (1.558–2.193) |
| Signals                   | Threshold and gain replay |     0.908 (0.693–1.072) |        1.565 (1.204–1.692) |
| 18 samples × 180 segments | Prepared grouped coverage |     2.309 (2.109–5.220) |        4.179 (3.207–8.014) |
| Grouped coverage          | Regroup                   |     2.626 (1.854–5.982) |       3.622 (3.172–11.527) |
| Grouped coverage          | Window-sized replacement  |    2.568 (1.305–49.433) |       3.733 (2.028–12.506) |
| 1,400 nested parents      | Prepared expansion        |     0.260 (0.240–5.602) |        0.307 (0.254–0.785) |
| Nested expansion          | Replacement               |     0.227 (0.213–1.096) |        0.259 (0.249–0.601) |

Median row packing into columns took 0.635 ms for signals, 0.150 ms for the
sample segments, and 0.063 ms for nested parents. Packing is excluded from the
prepared execution timings. The grouped coverage workload had the largest
execution gap. A whole-run CPU profile sampled the block-row iteration and field
readers most heavily in engine code, with categorical sweep work also visible.
Interleaved sample runs and per-row reader cost are candidates for a focused
follow-up profile. These measurements establish an isolated baseline. The
performance gate is the later end-to-end cutover test.

The work stops before the Core probe. Core and App callers still use the row
executor, and asynchronous subgraphs remain a design follow-up.
