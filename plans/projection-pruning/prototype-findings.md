# Evidence for projection pruning

[Implementation plan](projection-pruning-plan.md) ·
[Issue #815](https://github.com/genome-spy/genome-spy/issues/815)

The milestone 3 measurements use the implemented worker path. The earlier
experiments below used `ab0f35cfa`. Timings depend on the machine and should be
compared within each run.

## Milestone 3 worker replies

The implemented packer was tested with the ONT recipe and both synthetic BAM
windows below. All 12 outputs matched the retained columns and row order of full
replies after structured cloning. All 12 domain summary sets and the available
range indexes (six long-read, seven clipped) matched and were keyed by the
returned tables and block arrays. All 12 outputs qualified for pruning. The
first implementation kept two wide because generated legend containers inherited
the same relations. Those containers cannot accept authored children. Their
marks use separate data sources. Accounting for actual readers reduced the read
backbone from 34 columns to 15 and the mismatch layer from 15 to 10 under
encoded-only.

| Median time in ms                             |  Full | Named | Encoded |
| --------------------------------------------- | ----: | ----: | ------: |
| Chromium, first access to the long-read reply |  3.20 |  1.80 |    0.80 |
| Node, long-read graph through receipt         | 87.91 | 74.49 |   70.62 |
| Node, clipped-read graph through receipt      | 10.93 |  9.35 |    9.04 |

The Chromium replay rotated policies over 20 measured rounds after four
warm-ups. A dedicated worker ran the bound recipe with a preloaded input table
and posted each reply with its transfer list. The timing covers the first access
to `MessageEvent.data` on the main thread. All 12 row counts matched. Node used
16 measured rounds after four warm-ups, fresh graphs and lazy backings, and a
MessageChannel. Both exclude file I/O and rendering. The original interactive
browser workload included different inputs. In a separate Chromium run before
the legend fix, first access took 3.15, 3.25 and 2.30 ms respectively. Graph
execution varied between runs, so the Node totals are less precise than the
payload comparison.

A separate bounded replay used distinct `_clippedSequence` and `_clippedBase`
names. At 2,048 bases the V8 serializer estimated 4,402,000 bytes for the full
reply, 120,520 for named and 64,200 for encoded, excluding transferred buffers.
Adding the sequence to the cell tooltip raised the encoded reply to 4,270,754
bytes. The letter layer still omitted it. Both layers retained all bases in
order. The public example was unchanged.

## Start with the worker reply

The motivating browser measurement supplied for the
[ONT pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) was 15.4 →
4.3 ms of main-thread reply deserialization after adding three manual
projections. Rendered record counts stayed constant.

A separate Node 26.8.1 experiment used the example's actual worker recipe with
synthetic BAM windows, clips and mismatches enabled and a one-base indel cutoff.
It captured the tables before packing, applied candidate projections, ran Core's
packer and transferred replies through a Node `MessageChannel`.

| Policy                                       | Long reads, receive | Long reads, pack through receipt | Long reads, graph through receipt | Clipped reads, graph through receipt |
| -------------------------------------------- | ------------------: | -------------------------------: | --------------------------------: | -----------------------------------: |
| Full tables                                  |             4.80 ms |                         19.47 ms |                          69.50 ms |                             10.10 ms |
| Ordinary fields plus required private fields |             3.23 ms |                         14.40 ms |                          63.35 ms |                              8.86 ms |
| Only fields needed by bound consumers        |             1.31 ms |                          8.63 ms |                          56.43 ms |                              7.95 ms |
| Same with eager insertion previews           |             1.02 ms |                          7.95 ms |                          56.90 ms |                              8.13 ms |

The first two columns are medians over 20 warm packing trials. The other columns
use 16 separate replays with fresh graphs and fresh lazy backings. Trials
rotated policy order after warm-up. These exclude input construction, network,
browser scheduling and rendering. Compare policies within a column. The stronger
reduction belongs to the stricter policy. It would overstate the benefit of the
proposed 1.x default.

All 12 outputs matched the retained columns of the original round trip,
including selections, prepared domain summaries and available range indexes. The
deletion branch kept 10,894 rows and went from 25 fields to 20 or 7.
Precomputing the insertion tooltip's 60-base preview cut estimated cloned bytes
from 7.18 MB to 3.37 MB and matched 10,811 strings. The extra computation erased
the apparent timing advantage. Leave expression placement alone.

## A bounded regression for the memory failure

The
[reported failure](https://github.com/genome-spy/genome-spy/issues/815#issuecomment-7928818473)
used separate names for a whole clip and each base. The current example reuses
`_clippedBase`. Restore the two names **in a test fixture**. A clip of length
`L` can repeat an ordinary string of length `L` in each of `L` output rows.

| Clip length |  Full reply | Ordinary fields | Bound fields | Bound fields with explicit clip tooltip |
| ----------: | ----------: | --------------: | -----------: | --------------------------------------: |
|         256 |   122,639 B |        40,927 B |     26,204 B |                                93,211 B |
|       2,048 | 4,401,998 B |       153,397 B |     97,640 B |                             4,304,194 B |

V8 serialization estimates exclude transferred buffers. Both layers kept all
bases and positions. Explicitly requesting the original string restored it only
for the cells. A separate experiment relaxing the packer's dictionary text
budget reduced one full-width 2,048-base reply to about 198 KB. That depends on
repetition and dictionary limits. Evaluate it separately if needed.

A permanent test needs only a short clip. Inspect the actual packed fields,
offset-dependent positions, bases, tooltip rows and ID lookup. Assert that an
explicit request restores the field. Avoid a large allocation or a wall-clock
assertion.

## Findings that change the design

1. **Visible equality can hide API drift.** Six ONT layers matched on ordered
   encoder inputs, genomic and configured tooltip rows, and picking in the
   headless runs. Worker-only pruning still changed search, selections and
   readback. A later analysis formula lost a field. Applying a per-view mask to
   captured results restored parity in the probe. Production integration must
   also cover callbacks, nested values, multi-view selection origins and App
   consumers.
2. **Normalized positions survive loss of raw columns.** A start of 100 at
   offset zero and a start of 101 at offset one both produced the half-open
   interval `[100, 200)` on chr1 and displayed `chr1:101-200` after removing the
   raw columns. The generated start field name changed. The raw fields are
   useful for verifying duplicates when both are public.
3. **A valid fold can silently lose a sample.** For `c_a, b_a, b_b, a_b`,
   requesting only the second value still needs the name `c_a`. Removing it
   changed samples from `c, b, a` to `b, a` across a worker-to-local boundary.
   Reordering the first selected sparse row changed a two-file output from 5 to
   11 rows with the same physical columns. The local variant discovered the
   whole layout and omitted unneeded value readers. Over 512 rows × 96 samples
   it avoided 49,152 unused reads. Median execution was 2.09 ms for stock, 0.92
   ms with an explicit skip for unrelated fields and 0.73 ms for the variant.
   The variant assumed distinct aliases and a requested key.
4. **The set of active readers changes.** Two siblings read `x` and `z`.
   Inserting a local child needing `y` sent zero messages on the already active
   slot and failed after unsafe pruning. A hidden detail view failed the same
   way on first show. A generated legend could make that producer necessary at
   startup. Independent Parquet declarations with distinct projections loaded on
   first use and survived hide/show without refetch.
5. **Protecting every possible attachment is expensive.** The reverse pass
   inferred only `chrom` for the first CIGAR expansion with manual hints
   removed. Protecting all mutable container results instead forced four of five
   expansions and the shared input to keep everything. Replaying a fixed job
   with inferred input and supported copy lists preserved requested outputs. The
   experiment did not implement general replay on widening.
6. **Inactive slots are inexpensive in this example.** Three local insertions
   under `cigar-summary`, `read-layers` and `soft-clip-bases` all worked on the
   main thread. The first two failed under current worker placement. Reserving
   container relations increased available slots from 22 to 27 with the same 12
   initially active in the 84-step recipe. Each first insertion activated one
   output. A later reader reused that full output. This tested activation, not
   widening a previously narrowed output or changing worker placement.
7. **Source savings vary by format.** Median warm in-memory BAM packing fell
   from 1.061 to 0.398 ms for 264 long reads and from 0.616 to 0.175 ms for
   2,534 shorter reads with depth-only fields. Skipping qualities avoided a 3.81
   MB value buffer in the first case. Skipping sample calls for 200 synthetic
   VCF sites × 256 samples reduced parsing from 5.644 to 0.050 ms. These isolate
   reader work. BAM and indexed VCF still need the region bytes. Projected
   Parquet can additionally avoid column ranges when supported.

## Review probes

The two plan reviews used small in-memory probes against the existing prototype
and Core. These are failure cases for candidate implementations. Automatic
pruning and widening have yet to ship.

| Setup                                                                 | Observed result                                                                                        | Regression test                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Read `selected.datum ? selected.datum._score : -1` from a keyed point | The local expression returned 44. Both candidate worker projections returned `undefined`.              | Retain internal selection inputs even when the public snapshot omits them. Reveal the reader after selection. |
| Format a locus at 100 with public `chrom` and private `_pos`          | Both variants displayed `chr1:101`. Removing `_pos` from the backing changed whether `chrom` appeared. | Supply the same public record over both backings. Compare all tooltip rows.                                   |
| Evaluate a selected point's conditional color                         | Removing `__uniqueId` changed red to the unselected scale color.                                       | Resolve the swatch on the internal row and compare with the mark.                                             |

For the worker probe, use the real
[Graph](../../packages/core/src/data/columnar/graph.js) and
[DeferredWork](../../packages/core/src/data/columnar/deferredWork.js) with
simulated worker replies. Start with `{x: 1}`. Run a local `project` of `x`
followed by `formula(random())` with deterministic draws. Attach a reader
needing `y`. Activating another slot triggered a dispatch in the current
protocol. Hold it, then return `{x: 1, y: 2}` at the same worker data revision.

- While waiting, the new collector reported provisional `ready` with only `x`.
  [Readout completion](../../packages/core/src/data/columnarReadout.js) accepts
  provisional data. Assert that an uncovered reader cannot observe that snapshot
  or complete eager insertion.
- After widening, the original branch's draw changed from 0.1 to 0.2. Replacing
  the input invalidated the cache through `project`. With pruning enabled,
  require one draw in total or keep this boundary wide initially.

## Local reproduction

From the research checkout with workspace dependencies installed, run
`node tmp/projection-pruning/behavior.mjs`, then `clip.mjs` and `fold.mjs` from
the same directory with the same command prefix. `measure.mjs` and `replay.mjs`
also need the local `19000-long-200` and `19000-clipped-20` BAMs and indexes
under `tmp/bam-benchmark/data/`. The scripts use process-local source hooks. The
placement, source-only, dictionary, coordinate and review probes were additional
in-memory experiments. No milestone depends on those hooks, the local BAMs or a
network benchmark.
