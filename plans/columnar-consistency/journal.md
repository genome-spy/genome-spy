# Columnar consistency journal

See [final merges](#final-merges) for the shipped behavior and
[final review](#final-review) for outstanding issues and cumulative results.
Earlier entries record decisions at the time of each experiment.

## Phase 0 · evidence and design decisions

See the [plan](columnar-consistency-plan.md) for the proposed contracts and
delivery order. The audit started at `1751d157e`. Only Collect and its tests
changed under Core data during the audit. We rechecked the sort result on
[`9f2450400`](https://github.com/genome-spy/genome-spy/commit/9f245040001716d9dd76abd9693f3c4ad27d71eb),
the comparison point for future columnar work. The probes below ran in memory on
Node 26.8.1. They establish behavior or storage shape. No elapsed-time baseline
or end-to-end browser comparison has been taken for this project.

### Findings that constrain the design

- **Partition identity.** Sort two unfaceted files A [1, 3] and B [2] by x,
  filter out x = 2, sort again, then compute Window row numbers. Uint32 retains
  A, empty B, A and returns [1, 1]. Array and Float64 rebuild the runs and
  return [1, 2]. The
  [Window batch contract](../../docs/grammar/transform/window.md#batches) and
  the empty-tree precedent in
  [Dendrogram](../../packages/core/src/data/columnar/transforms/dendrogram.js)
  favor keeping the boundary on an unchanged sort. Reordering and regrouping
  have different semantics.
- **Storage amplification.** Interleave two equal-sized files of even and odd
  Uint32 positions with Collect, then Bin with step 10. For 64, 128 and 512
  logical rows the sums of both edge column lengths were 4,096, 16,384 and
  262,144. These are slots, not heap bytes. Use the
  [Stack precedent](../../packages/core/src/data/columnar/transforms/stack.test.js)
  and compare a dense control. Label writers also allocate per physical run.
- **Empty schemas.** Filter all rows, Project known fields, then retain a typo.
  Formula, Bin and Coverage reject it. RegexExtract, Window, Pileup, field
  Flatten, SetIntersection and CategoricalCoverage accepted it. This is a
  difference in what the binding knows, independent of how many columns we
  should decode. Empty CSV and Arrow also lose known names at ingestion.
- **Sparse layout.** Group `[{g:"a", s1:1}, {g:"b", s2:2}]` by g and apply
  RegexFold with `^(s[12])$`. The first group's layout supplies both labels.
  Reversing the groups changes which value disappears. The legacy FileBatch
  comment assumes homogeneity while
  [RegexFold tests](../../packages/core/src/data/columnar/transforms/regexFold.test.js)
  allow missing fields. Pin the supported sparse cases without redefining all
  layouts from a union of keys.
- **Presence and identity.** Internal short typed or dictionary columns can
  produce a zero or first label after combine.
  [Fold tests](../../packages/core/src/data/columnar/transforms/fold.test.js)
  expect short measures to yield undefined. Two Project aliases of a list
  compare equal by reference on ordinary arrays and unequal on packed lists.
  Grouping repeated visits to one such value produces one group versus two.
  Lookup object defaults on repeated rows can similarly change identity when
  compacted. Preserve the presence rules now. Broader identity changes need a
  defined consumer contract.

### Phase 0 revision · physical column types

The original plan checked logical results and allocation lengths. Both can stay
unchanged when a four-byte value becomes an eight-byte value. Phase 2 now checks
[storage and promotion](columnar-consistency-plan.md#column-types-and-promotion)
at the output of the operation that chooses the representation.

- **Inherited values.** On the same baseline, cross Uint32 positions
  `[10, 4000000000]` with a Uint32 field containing 0 through 299. The two
  600-element outputs used 2,400 bytes on the primary side and 4,800 bytes on
  the foreign side.
  [Cross](../../packages/core/src/data/columnar/transforms/cross.js) converts
  numeric foreign fields to Float64 before repetition. Packing that result and
  structured cloning preserved both types. This exercised the packer directly.
  Cross itself ran locally.
- **Side updates.** Holding the primary block fixed, replace a Float64 side with
  equal Uint32 values. Cross reused the previous wide output. Once layouts can
  differ, check storage compatibility before reusing a result.
- **Generated values.** FlattenSequence emitted Float64 for `"AC"` at starts 10,
  4,294,967,294, 4,294,967,295, −1 and 0.5. Only the first two spans fit Uint32.
  The
  [existing test](../../packages/core/src/data/columnar/transforms/flattenSequence.test.js)
  also expects Float64 for in-range positions. Revise that expectation with the
  implementation and keep an explicit overflow case.

Use the column's own representation for copies and a range proof for new
coordinates. A field-level type declaration would have to reconcile different
blocks, selections and source replacements. The inspector can read observed
types from published blocks on demand. The byte counts above describe typed
views. They establish neither peak memory nor elapsed time.

### Independent proposals and cross-critique

Four reviewers proposed designs independently, then tested the competing choices
against the graph, storage, transform and source interfaces.

| Proposal                                               | Counterexample or cost                                                                                                                   | Decision                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Move every field rule to a new descriptor              | Moving ten options can leave authors making the same ten decisions.                                                                      | Keep factories. Derive several facts from one set of names before changing storage of the rules. |
| Always apply collector mappings                        | A new sibling can cause volatile computation to run again. A fixed reader can lose collision evidence.                                   | Explicit planning lifetime and replay choice. Preserve existing source opt-ins.                  |
| Prepare every output per occurrence                    | A deterministic physical-row calculation can safely share a value. Gathering its repeated parent rows can duplicate wide packed columns. | Select the row contract in the helper. Measure the multi-output case before adding it.           |
| Enforce alignment everywhere                           | Public ingress already checks lengths, but internal operators have short-column tests.                                                   | Aligned producer contract plus a presence-preserving fallback where short inputs are supported.  |
| Make every reader return a new files or resident union | Changes URL, sequence and window protocols for a small reduction in staging branches.                                                    | Adapt the current shapes at publication and keep the acceptance handshake.                       |

Three counterexamples were particularly useful.

1. **Late attachment.** Source `{seq:"A", spare:1}` → FlattenSequence on seq →
   Formula `random()` as r → Project r. Attach a sibling Project spare at
   FlattenSequence and settle with no input update. With named collectors the
   original result stayed unchanged. Simulating unconditional use of the
   collector overrides republished a different r. A different probe showed an
   unrelated collector with a field callback can change the initial expansion
   width. Hence the binding should explicitly select the planning mode.
2. **Optional data.** For a primary BAM record with `start` and `name`, a
   foreign Lookup keyed by start writing name must fail on collision. Applying
   only its collector input map upstream of Project start drops name and makes
   the same record succeed. Also, removing fixed mapping from Filter and CIGAR
   expansion would undo already tested selective BAM decoding.
3. **File splitting.** On the baseline, create eight samples with 1,024 rows
   each, dictionary sample labels and `x = 8 * row + sampleIndex`. Collect by
   sample, sort by x, then MergeFacets on x. One shared block gave one merged
   block. A block per file gave 8,192 merged blocks. Both emitted 8,192 rows and
   sampleCount 8. Summed physical lengths rose from 8,192 to 8,388,608, counting
   shared storage repeatedly. This is potential downstream allocation pressure,
   not a measured heap increase. Multiple BigBed files with disjoint measurement
   schemas also reproduced incorrect RegexFold labels when collapsed. Review
   correctness and fragmentation together.

### Comparisons and constraints

- [DuckDB's vector formats](https://duckdb.org/docs/stable/internals/vector)
  provide a generic access path for different layouts. GenomeSpy already has
  binders and gathers, so use them as the common fallback.
- [Arrow's columnar format](https://arrow.apache.org/docs/format/Columnar.html)
  separates logical values, validity and physical layout. GenomeSpy must also
  retain JavaScript property absence and explicit undefined.
- [DataFusion's scan contract](https://docs.rs/datafusion/latest/datafusion/datasource/trait.TableProvider.html)
  distinguishes returned columns from inputs needed by pushed filters. Here a
  second constraint is dynamic attachment to a retained result.

These are conceptual comparisons. No external code or dependencies are needed.
Existing [projection work](https://github.com/genome-spy/genome-spy/issues/815)
and
[Arrow batch measurements](https://github.com/genome-spy/genome-spy/issues/803)
inform the design. Recheck the current typed path before taking historical
reports such as [#879](https://github.com/genome-spy/genome-spy/issues/879) as a
current implementation gap.

## Separate findings to track

- [Inline text](../../packages/core/src/data/sources/inlineSource.js) iterates
  promises returned by BED and VCF readers. URL decoding awaits them after Vega
  has already tried to parse fields. Share async row decoding while preserving
  synchronous inline arrays. Related
  [#783](https://github.com/genome-spy/genome-spy/issues/783).
- [Tabix TSV](../../packages/core/src/data/sources/lazy/tabixTsv.js) infers
  `"01"` as numeric and returns `"1"`. Preserve the original index name before
  inference. Test both prefix modes.
- [Scored labels](../../packages/core/src/data/columnar/kernels/scoredLabelSelection.js)
  bisect interval ends in start order. On domain [70, 100], adding [1, 10] made
  a visible [0, 100] disappear. Candidate pruning needs an overlap-safe bound
  and exact overlap checks before top-k selection.
- [Worker packing](../../packages/core/src/data/worker/packTable.js) retained a
  2 KiB view but cloned its entire 16 MiB buffer. Assess shared buffers across
  exports before copying. The existing worker guide documents whole-backing lazy
  string decoding. FilterViewport sent columns where Filter sent only indices
  over a host table. Measure transfer and subsequent host work together.
- URL descriptors with attached fields can disable Parquet projection. Attached
  sample names can also defeat VCF genotype pruning. Require collision checks
  and known descriptor fields before narrowing. Worker-resident source encoding
  hints and broader ordering propagation remain measurement-driven.
- Refresh the
  [worker transform list](../../docs/api/worker-execution.md#transforms) for
  Fold and FilterViewport. Check debounced worker transforms during placement so
  the error identifies the authored constraint.

## Round 1 · 2026-12-27

All comparisons below use Node 26.8.1 and the master baseline `9f2450400` on the
same Mac. Check materialized values first for equivalent workloads. Alternate
baseline and candidate, warm up for four batches, then measure twelve batches
with collection before each batch. Times are median milliseconds per operation,
with third and tenth ordered samples in brackets. These are isolated probes.
Production deltas count non-comment JavaScript lines under packages, excluding
tests and declarations.

### Collect file partitions

An identity permutation on the comparison path now keeps empty file runs. The
new test failed on ordinary and Float64 keys before the fix. Collect and Window
tests cover Uint32 parity, real reordering and a keyed facet after review.
Production +7/−0. On 64 blocks of 1,024 fractional keys, 12 sorts per batch,
ordered runs took 0.384 [0.372–0.401] → 0.389 [0.376–0.418] and reversed block
order took 1.435 [1.431–1.450] → 1.419 [1.414–1.432].

### Missing cells in gathers and combines

Bin review exposed a dependency. Compaction of an internal short dictionary
could emit code zero for an absent cell. Land the gather PR before Bin. Preserve
absence through indexed fallback and keep padding and explicit undefined
distinct. Review also caught a bitmap reader treating an absent cell as null.
The regression covers direct and indexed readers. Production +21/−12.

Reverse 65,536 positions in one column or combine two inputs using alternating
slots, 100 operations per batch. For Uint32, combine took 0.076 [0.066–0.093] →
0.073 [0.065–0.090] and gather 0.037 [0.036–0.044] → 0.040 [0.037–0.045] on the
unchanged typed gather path. For a two-label dictionary, combine took 0.257
[0.234–0.287] → 0.251 [0.237–0.287] and gather 0.201 [0.193–0.221] → 0.203
[0.194–0.230]. An initial bounds check cost about 5% on dictionary gathers.
Reusing the code load removed the repeatable difference.

### Sparse Bin allocation

Bin now uses the existing sparse block preparation before binding the reader.
The stacked base is [#1026](https://github.com/genome-spy/genome-spy/pull/1026)
at `8dba5f76a`. Review added a regression requiring the missing-field diagnostic
for a short dictionary. Production +5/−5.

With two files of 512 alternating Uint32 positions sorted together, step 10, the
sum of both output lengths fell from 1,048,576 to 2,048 slots. Five operations
per batch took 0.576 [0.558–0.629] → 0.294 [0.272–0.361] ms each. A dense
100,000-row file, 30 operations per batch, took 0.798 [0.795–0.822] → 0.763
[0.742–0.782] with unchanged lengths. Both comparisons use the stacked base and
verify all materialized rows.

### Cross column types

[Bin #1027](https://github.com/genome-spy/genome-spy/pull/1027) targets
`codex/gather-presence`. Node CI targets master and main so rebase and retarget
after #1026 merges. Run CI before merging Bin.

Cross now checks contributing blocks before choosing typed foreign storage.
Review added a mixed Uint32 and fractional Float64 case. Comparing constructors
before reusing equal values avoids retaining a stale, wider result. Production
+47/−37 and three declaration lines. Preparing directly from blocks removed a
small slowdown in the first version's controls.

Cross 512 Uint32 primary rows with 512 numeric side rows. For 60 new operators
per batch the Uint32 median fell from 0.176 [0.174–0.178] to 0.133 [0.133–0.135]
ms. Ordinary arrays took 0.177 → 0.169 and Float64 0.178 → 0.168. Alternating
two cached side tables (90 updates per batch), Uint32 took 0.052 → 0.027 ms
while ordinary and Float64 inputs stayed at 0.052 and 0.053 ms respectively. The
expanded Uint32 side occupies 1 MiB instead of 2 MiB.

### FlattenSequence positions

The selected span ends at the last base. CIGAR keeps its exclusive end. The
first implementation retained all starts, adding eight temporary bytes per input
row. Review prompted one-base controls. The final sizing pass checks starts
until one requires Float64, then rereads starts during emission. Writing the
parent index in the base loop removed a separate fill per sequence. Tests cover
the Uint32 boundary, late overflow, fractions, negatives, selections and packed
worker replies. Production +29/−12. Land Collect #1025 first to keep the same
partition behavior when short coordinate blocks use radix sorting.

Expand 2,048 sequences of 64 bases then sort the resulting positions with
Collect. Twelve operations per batch took 2.950 [2.928–2.969] → 2.582
[2.568–2.596] ms for contiguous integer starts and 3.311 [3.289–3.339] → 3.189
[3.174–3.218] ms with a fractional offset. With 65,536 single bases, starts
spaced 64 apart, timings were 2.878 → 2.595 and 2.973 → 2.396 ms. The compact
output uses four bytes per position. Wide output stays at eight.

### RegexFold facet layouts

For each file, take the first visible row in each facet. Later blocks in the
facet still use that layout. Review exposed a slowdown when every facet ran the
regular expressions again. Reuse an identical ordered set of visible names. Only
skip discovering those names when every physical row is dense and the columns
and length match. Moving the flat-column check outside Fold's inner loop covered
the remaining cost. Production +33/−15.

For 4,000 rows and 32 Uint32 measures, 30 folds per batch, one facet took 0.228
[0.227–0.229] → 0.163 [0.162–0.165] ms. Splitting into 100 distinct files took
0.646 → 0.559. For 100 blocks from the same file the first fix regressed from
0.347 to 0.649. The final comparison was 0.347 → 0.340. For 256 selections of
four rows from one file with 128 Float64 measures, 1.878 [1.872–1.892] → 1.830
[1.817–1.842]. The sparse regression verifies the previously lost labels
explicitly.

A 4,096 × 16 packed-list Fold control initially looked about 4% slower (0.942 →
0.984 ms). Running identical code in both checkouts reproduced that gap (0.944 →
0.989). Reversing module load order gave 0.975 → 0.951 for baseline versus
candidate. No consistent direction.

### Inspector column storage

The Dataflow panel lists the representations observed across blocks for each
field in a host publication. Count each distinct typed view once per field, even
across separate dictionary wrappers. Report the view's byte length. Dictionary
bytes cover codes only. Sizes without a known typed view are unknown. Shared
buffers may overlap, so summing the table does not give heap usage.

Review added coverage for two wrappers sharing a two-byte slice of a larger
buffer. The seven snapshot and panel tests passed, including mixed widths and a
lazy decoder with value previews disabled. A Chromium check with a long name
exposed poor contrast and wrapping. Inheriting the panel font and color fixed
both. The final table fit the detail pane without horizontal overflow.
Production +72/−6 for the snapshot and UI. No throughput benchmark was needed
because only Inspector refreshes do this work.

### Combined verification before merge

Each PR has separate implementation, review follow-up and simplification
commits. Tested the seven changes together in a detached worktree. Applied the
Bin branch once because it already contains the gather fix. No merge commit was
made.

| PR                                                                          | Tested revision | Production JS added | Removed |
| --------------------------------------------------------------------------- | --------------- | ------------------: | ------: |
| [Collect #1025](https://github.com/genome-spy/genome-spy/pull/1025)         | `0cc151a68`     |                   7 |       0 |
| [Gather #1026](https://github.com/genome-spy/genome-spy/pull/1026)          | `8dba5f76a`     |                  21 |      12 |
| [Bin #1027](https://github.com/genome-spy/genome-spy/pull/1027)             | `66d7eeeef`     |                   5 |       5 |
| [Cross #1028](https://github.com/genome-spy/genome-spy/pull/1028)           | `fea1347aa`     |                  47 |      37 |
| [FlattenSequence #1029](https://github.com/genome-spy/genome-spy/pull/1029) | `a9e86ad9a`     |                  29 |      12 |
| [RegexFold #1030](https://github.com/genome-spy/genome-spy/pull/1030)       | `2454fe03b`     |                  33 |      15 |
| [Inspector #1031](https://github.com/genome-spy/genome-spy/pull/1031)       | `7240c3c2f`     |                  72 |       6 |
| Total                                                                       |                 |                 214 |      87 |

The six runtime changes add 61 net production lines and three declaration lines.
Inspector adds 66 production lines for the new snapshot and table.

All 665 tests in 64 files passed across columnar dataflow, workers, reactive
inputs and Inspector snapshots and rendering. Core type checking and release
validation passed. A separate FlattenSequence → Collect → Window check used
sequences A, empty, C from files a, b, a. Integer and fractional inputs both
produced row numbers `[1, 1]` across the empty file. The Bin test with a short
dictionary still reported the missing input. The planning branch remains
separate. Recheck Bin against master after #1026 lands.

## File boundary experiment

### 2026-12-27 · Round 1 decisions

This entry supersedes the earlier recommendation to preserve empty separators.
The [progress table](columnar-consistency-plan.md#round-1-progress) links the
PRs and squash commits. Closed #1025 without merging. Merged #1026, #1028 and
#1031. Retargeted #1027 to `master`, then replayed only its three Bin commits
onto `d5a546080`. Range comparison and file checks showed no changes to those
patches. All 15 focused tests, release checks, Node CI and the site preview
passed on `2a0eec1ce` before merging #1027 as `e3f469077`.

The four merged changes add a net 85 production JS lines, including 66 for
Inspector, plus three declaration lines. Hold #1029 because changing position
width can change which Window results a sort produces. Hold #1030 because the
first visible row can omit later samples. Neither branch changed here.

### What we tried

In a detached worktree at `9f2450400`, used one computation scope per facet
including the null key, retaining explicit groups. Removed file-based splits
from stateful operators. Borrowed consecutive runs and combined interleaved
blocks with matching column names in order. Discovered fold layouts from visible
keys per block and tried per-block inheritance in CIGAR and mismatch expansion.
Kept descriptors on source blocks. Tested a header selection hook in the
delimited reader with demand inferred outside the binder.

The experiment removed 30 net production lines across 13 Core JS files by the
TypeScript parser count. That excludes the external demand experiment, worker
integration and any future compatibility fixes. Core type checking passed. There
is no production PR for the prototype.

Ran Core data, facet dataflow, debug snapshots, App MergeFacets and dataflow
bench tests with Vitest. The baseline passed all 1,132 tests. Changing
calculation scope alone broke 11. The combined experiment failed 32, grouped by
the first failing assertion.

- 11 in Window including legends, Coverage, self-Lookup, Dendrogram and
  SetIntersection. Some encode file resets. Others protect real use cases such
  as repeated VCF identifiers and tree diagnostics.
- 18 in Collect, Stack, MergeFacets, worker packing and Tabix. Some assert
  physical block counts or file tokens. Others expose lost dictionary
  compactness or reuse across mixed arrays.
- Three in RegexFold and CIGAR. A whole chunk missing an inherited column can
  change an own undefined property into an absent one. Projecting `qual` after
  FlattenCigar succeeded combined and failed split.

On merged `master` (`e3f469077`), all **1,138 tests in 117 files** passed.
Reapplying the experiment there failed 33. The additional Bin test checks
alternating file identity. Independently removing metadata at source packing
broke 14 of 40 targeted tests, including Inspector URL access and rejection of a
misspelled retained field on empty Parquet input.

### Patient cohort and field demand

Used synthetic TSV on Node 26.8.1 on macOS, with no original patient data,
network or rendering. Generated 300 headers with 300 variants each and sample
counts cycling through 1, 2, 2, 3, 7. Parsed numeric fields with `auto`, kept
90% with `Q > 0`, folded AF and DP, projected position, sample and AF, then
collected by sample through the Core graph. All arms matched on values, order,
labels and 243,000 output rows across 900 facets. This includes 30 null AF
values and 16,200 own undefined values for DP-only samples.

For an unshared fixed prefix, propagated Project's input names through
RegexFold, keeping every matched measurement including DP, then added Filter's
requirements. Resolved that demand separately against each header. Narrowed
token storage and conversions. D3 still tokenizes all fields. Three warmups and
nine measured trials per arm with GC between runs gave the following medians in
milliseconds with interquartile ranges.

| Extra numeric fields |               Baseline |   Prototype, full read | Prototype, inferred fields |
| -------------------- | ---------------------: | ---------------------: | -------------------------: |
| 80                   | 336.08 (334.68–336.93) | 336.57 (334.31–337.46) |     156.99 (155.74–158.46) |
| 0                    |    36.51 (36.23–37.09) |    36.89 (36.47–37.19) |        37.74 (36.91–37.92) |

On the wide input, parsing went from 320.46 to 144.55 ms and folding from 7.09
to 4.39 ms. Source typed backing fell from 61,344,000 to 3,744,000 bytes with
9,000 ordinary array slots in both. The existing graph already limited expansion
to 729,000 slots. The gain comes from reading less. Profile the roughly 3%
narrow-input cost before shipping.

Dynamic access and open output kept a full read. A misspelling lost available
field suggestions until unknown names also forced a full read. A consumed or
skipped name can still confuse that check. Resolve against logical output. Check
collisions with generated names, attached labels, sharing and worker transport
before enabling the shortcut. Of 305 example JSON files, seven used RegexFold,
none used `skipRegex`, and two BAM examples contained four `copyFields` lists.
Keep existing controls until the semantics and migration are covered. Use
[#815](https://github.com/genome-spy/genome-spy/issues/815) and
[#940](https://github.com/genome-spy/genome-spy/issues/940) for follow-up.

### Other formats and controls

- **Parquet.** Generated five uncompressed 300-row files in DuckDB 1.5.0 with
  the same sample pattern and 80 extras. Resolving names after each footer
  decoded 39 of 439 columns. A shared union fell back to all 439. Verified 4,050
  outputs including five nulls and 270 undefined AF values. In-memory range
  responses for the default 512 KiB tail sent 278,635 bytes in ten requests,
  covering all 278,630 file bytes plus five probes. A 16 KiB tail sent 126,215
  bytes in 20 requests. Latency was unmeasured.
- **VCF.** Genotypes are nested in SAMPLES. Indexed reads can skip the whole
  field. Eager reads still parse it. The two-file breakend regression from
  `51a9a40ab` reuses IDs. With a patient URL template, a self-Lookup from
  `[patient, INFO.MATE_ID[0]]` to `[patient, ID[0]]` gave all four correct mates
  with one source and two fetches. Unlabeled inputs still need a way to
  distinguish repeated IDs before the default can change.
- **BigWig.** Used the real reader with in-memory feature arrays for eight
  samples of 1,024 three-base intervals each. Checked all 8,192 records, sample
  count and coverage after grouped Collect, MergeFacets and weighted Coverage.
  Measured those steps without I/O over 24 alternating batches of 24 after 18
  warmups. Packed input took 0.598 → 0.590 ms. Splitting samples and
  interleaving starts at `8i + sample` gave 1.734 → 0.861 ms and 8,192 blocks →
  one, but retained 32 KiB more typed storage. Consecutive starts kept eight
  blocks and took 0.831 → 0.868 ms. A repeat confirmed both directions. Keep
  BigWig packed.
- **Ordinary TSV.** Parsed 32,768 intervals with scrambled positions, sorted and
  ran Window and Coverage. Six warmups and 16 alternating pairs of five gave
  11.735 → 11.614 ms with identical retained storage.
- **ONT.** Replayed the
  [pileup](../../examples/core/lazy-data/na12878-ont-pileup.json) headlessly
  with captured BAM and index responses, in-process worker transfers, soft clips
  enabled and both copy lists intact. Four warmups and 12 alternating pairs gave
  443.46 → 436.20 ms for load, 225.09 → 222.83 ms for a 25 kb pan and 219.19 →
  216.64 ms for a mapping quality filter at 30. Six track counts and 17 sampled
  rows per track agreed excluding picking IDs. Transfer and retained typed bytes
  were unchanged.

### Counterexamples that decide the order of work

1. **Equal column names do not prove equal membership.** Two sparse blocks both
   expose `p, s1, s2`. Selected rows at 1 and 3 have only s1 and the row at 2
   has only s2. Folding produces three rows. Sorting by position and combining
   first produced six. Refusing sparse combines fixed that case. Testing own
   properties per row also worked for one measure, including zero, null and own
   undefined. Multiple measures need a rule.
2. **A declared header differs from sparse records.** For rows containing both
   samples, only s1, then both, block discovery gave six together and five
   split. Materializing declared fields as own properties before splitting gave
   six both ways. A projected-away measure must stay gone. Preserve active
   layout independently of file identity and block size.
3. **Changing calculation scope can create invalid intervals.** A file ending
   with [10, 15) followed by [2, 4) produced [10, 2) without a guard. Rejecting
   descending starts and repeated chromosome runs caught invalid inputs. Sorted
   overlapping intervals yielded depths 1, 2, 1. Window gave [1, 2] across the
   empty separator with both position widths.

Start with selective TSV reading. Keep validation and inspection metadata.
Migrate explicit groups one family at a time and settle measurement membership
before attempting general block coalescing.

## Delimited source projection

### 2026-12-27 · First fixed header request

The implementation at
[`0f9cd5211`](https://github.com/genome-spy/genome-spy/commit/0f9cd5211fa625891823a0b813b60271044fad41)
targets `master` at `e3f469077`. This is a slice of
[#815](https://github.com/genome-spy/genome-spy/issues/815). It leaves file
partitioning, field visibility, replay and the public transform options alone.

The binding starts from an unshared source owner's inclusive Project. Its
existing root mapping and the optional Filter's static reads bound the request.
RegexFold removes generated names and supplies every pattern. The built-in CSV
and TSV reader applies the request to each header before allocating token
arrays, preserving file declarations. It still downloads and tokenizes the full
file. Automatic and unparsed columns can use this path. Explicit parse maps,
attached descriptor fields, branches, publication, ambiguous outputs, missing
inputs and dynamic reads keep a full read. A later Parquet PR can resolve the
same request at footer time.

Worker placement previously rejected RegexFold. Moving it to the shared portable
factory enabled the same pipeline in a worker. Tests used the real reader with
structured cloning and checked decoded columns in both modes. This avoids
shipping a host closure or teaching a reader how to fold rows.

Independent review of `5ba33aae6` found three cases addressed in `1949bf590`. A
category filter has no static mapping, so keep its inputs wide. An empty
`skipRegex` acts like an omitted exclusion. When a later view requests a full
read, let additional readers reuse that load. The cleanup shares the retained
field predicate with the runtime and takes the change from +79 to +69 net
production JS lines (+90/−21), plus seven declaration lines.

Reused the [synthetic patient cohort](#patient-cohort-and-field-demand) on Node
26.8.1. Compared the real delimited reader and Core graph from both revisions,
using the new planner on the candidate. Timing covers parsing through
settlement, excluding one-time planning, downloads, worker transfer and
rendering. Six warmups and 15 alternating trials per arm with GC between trials
gave these median milliseconds and interquartile ranges.

| Unused fields |                   Base |                     PR |
| ------------- | ---------------------: | ---------------------: |
| 80            | 333.45 (332.72–334.25) | 153.45 (152.25–154.32) |
| 0             |    35.41 (34.98–35.86) |    35.74 (35.04–36.85) |

The wide read kept 3,744,000 bytes of typed source storage, down from
61,344,000. Both retained 9,000 ordinary array slots. All 243,000 output rows,
900 facets, 30 null values and 16,200 own undefined values agreed. The first
inline implementation cost 2.38 ms on the narrow case. Moving header selection
out of the hot callback reduced this to 0.16 ms in a 19-trial check and 0.33 ms
in the final run. The latter is about 1% with overlapping ranges. Retain the
narrow control in future reader work.

All 1,148 tests in 118 files passed across Core data, facet dataflow, Inspector
snapshots, App MergeFacets and dataflow benchmarks. Core type checking, lint on
the changed code, release checks and release status passed.

### 2026-12-27 · Hold #1033 pending composable field planning

The
[detector in #1033](https://github.com/genome-spy/genome-spy/blob/0f9cd5211fa625891823a0b813b60271044fad41/packages/core/src/data/columnar/headerProjection.js)
recognizes one pipeline prefix. Two static filters already defeat it. The reader
measurements remain useful, but the design fails the
[optimization rule](columnar-consistency-plan.md#optimization-rule). Broad
patterns based on shared guarantees remain acceptable. Require the replacement
to compose operator declarations before extending pruning to other readers.

## Field planning review

### 2026-12-27 · Architecture proposal after #1033

Reviewed
[master at `e3f469077`](https://github.com/genome-spy/genome-spy/commit/e3f46907707184374cc5300577faac74a21e65c5)
and
[#1033 at `0f9cd5211`](https://github.com/genome-spy/genome-spy/commit/0f9cd5211fa625891823a0b813b60271044fad41).
Three independent reviews covered graph lifetimes, schema-dependent requirements
and simplification. Each challenged the combined proposal against a different
failure case. The
[design](columnar-consistency-plan.md#composing-field-requirements) awaits
review. No production changes were made.

**Agreement.** Reuse the backward mapping at one operator. Keep separate
decisions about which readers count, which projections can replay and whether
data can be loaded again. The existing leading Project path was a deliberately
cautious first step. It can determine literal names before URL sharing. Keep its
tested behavior and leave replacement out of PR 1.

| Alternative examined                                        | Decision and evidence                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use the live graph's demand for fixed I/O                   | A later child can need fields the first child discarded. A collector mapping can also cause volatile results to change on replay. Keep the owner boundary and the [earlier counterexamples](#independent-proposals-and-cross-critique).                                                                                                      |
| Infer replay from the presence of a field callback          | [Worker regions](../../packages/core/src/data/worker/region.js#L125-L147) know all requested exports. [Graph planning](../../packages/core/src/data/columnar/graph.js#L304-L361) sees attached collectors. A dormant encoded export and a named first subscriber distinguish the two decisions. Defer policy changes.                        |
| Infer pattern forwarding from field origin or operator name | Both [filter implementations](../../packages/core/src/data/columnar/transforms/filter.js) advertise the same name and origin. Category selection lacks a static input mapping. [Identifier](../../packages/core/src/data/columnar/transforms/identifier.js) can add a field while declaring inherited origins. Require a positive guarantee. |
| Reconstruct the transform graph per file header             | The [worker reader](../../packages/core/src/data/worker/readerRunner.js#L91-L108) runs before the table recipe. Replaying a second recipe or round-tripping headers adds work and semantic duplication. A cloneable overestimate of required values already addresses the measured annotation cost.                                          |
| Decode only the measures returned by Project                | Dropping names can alter validation, row count and order. Revisit only with both an ordered active schema and a measured benefit from skipping unused matched values.                                                                                                                                                                        |

### Reproduction notes

Read-only Node 26.8.1 probes used the repository's delimited reader and real
operator factories. No new timing claims.

- **Detector.** On #1033, the header `Q, pos, A_AF, A_DP, unused` and Filter Q →
  RegexFold AF/DP → Project sample/AF decode Q, A_AF and A_DP. Adding Filter pos
  before the fold or Filter dp after it restores all five columns. Require the
  replacement to skip `unused` in all three cases.
- **Aliases.** On master, after two static filters, Project `[first, second]` as
  `[B_DP, A_AF]` with values 6 and 3. Fold AF then DP and project sample and AF.
  The result is A with 3 then B with an own undefined AF. Applying the patterns
  to the original names would lose both.
- **Overwritten name.** With ordered columns `A_AF, B_AF, locus, C_DP` and
  values `4, 5, L6, 8`, RegexExtract `L(.+)` writes A_AF from locus. Folding AF
  then DP gives A, B, C. Omitting the overwritten input A_AF appends the
  replacement at the end and yields B, A, C. The old value is unused but the
  position of its name matters.
- **Validation.** With only `A_AF, Q`, Filter `Q > 0` followed by the same fold
  produced zero rows at Q=0 and a missing DP pattern error at Q=1. Validating
  the full fold in the reader would make Q=0 fail.
- **Sparse rows.** Selecting either row of `[{x:1,s1:12},{x:2,s2:23}]` leaves
  the same column keys but changes the sample seen by RegexFold. A reader's
  header can bound decoding while the operator still decides membership from the
  active input.

### Ownership and deletion checks

A primary URL can also be the
[Lookup side input](../../packages/core/src/data/transforms/auxiliaryData.js) of
the same view. Both uses can share one connection with one owner. Check actual
reuse before narrowing. A later independent reader of a narrowed URL needs a
separate publication. Reuse that full load for later readers. Preserve existing
URL projection keys and avoid adding another cache.

The first PR removes an eight-line local walk from the binding but moves
iteration into the graph. Expect little net reduction. The next steps avoid the
20-line
[sequence detector](https://github.com/genome-spy/genome-spy/blob/0f9cd5211fa625891823a0b813b60271044fad41/packages/core/src/data/columnar/headerProjection.js)
and the extra operator array on #1033. Those savings are relative to the held
branch. Static filters and viewport filters can share their read mapping. Keep
sparse cell checks distinct from name checks. If deleting pattern support would
require changes to ordinary transform authors, graph cache identity or public
visibility, revisit the boundary before merging.

## Shared field mapping

### 2026-12-27 · Fixed interval-source reads

[`1631e4f09`](https://github.com/genome-spy/genome-spy/commit/1631e4f09e03f4659b0dfa71becf3e7364e64779)
builds on `e3f469077`. The binding still owns source eligibility. The graph
walks the bound path using the same top-level mapping as graph planning. It
keeps required and retained sets separate and passes the retained roots to the
existing interval reader. The leading Project optimization, URL identity and
collector replay rules are unchanged.

The VCF regression starts with a filter so it exercises the bound path. An
earlier Project still bounds a dynamic filter and the reader skips genotypes.
Independent review prompted the converse BAM check. A Formula before Project
keeps the full decode because its narrower mapping is for collectors only.
Review also verified that optional roots remain retained without becoming
required.

After simplification, production JS changed by +11/−7 against `e3f469077`.
Keeping the existing path iterator and field helpers avoided another
implementation. All 179 tests in seven targeted suites passed, as did Core type
checking, changed-file lint, formatting, `release:check` and the repository's
`release:status`. The extra branch-only Changesets query reported no new
fragment, as expected for this internal refactor. The walk runs once at binding
with no change to row processing or reader work. No throughput benchmark was
needed.

### Composable delimited reads

[`9649b16db`](https://github.com/genome-spy/genome-spy/commit/9649b16dbde9e4a2b06699e33e0d2bbb315ed027)
builds on #1034. The first consumer ships with the mapping. The graph asks
operators for their inputs and starts with all outputs of the owning view. A
pending pattern survives filters with known reads. Another operator is asked for
all outputs, so an earlier inclusive Project can still bound a read. RegexFold
adds all patterns and removes generated names. File order, missing roots and
full declarations stay with the reader. A shared connection stays wide. No
sequence test, second traversal or cache of patterns. No changes to the leading
Project or public field policy.

Independent review found a redundant second download after an explicit parse map
or custom reader. Exclude these from inferred projection. The regression checks
one fetch. Tests also cover a Lookup sharing the same URL, later insertions,
aliases before a dynamic filter, consumed or excluded roots, worker transfer,
template labels and a sample with only an unrequested measure. The
simplification pass flattened the fold mapping and removed a redundant map
deletion. Production code including types went from +78 to +76 net (+104/−28).
Core type checking, changed-file lint and formatting, release checks and 1,153
tests across 118 suites passed.

Repeated the [cohort](#delimited-source-projection) against the exact PR base in
Node 26.8.1. Six warmups and 15 alternating measurements include parsing,
filter, fold, project and grouped collect. With 80 unused columns median time
fell from 337.1 to 156.2 ms and source typed storage from 61,344,000 to
3,744,000 bytes. Without extras it went from 37.5 to 38.2 ms. Reversing order
with 15 warmups and 55 repetitions gave 38.2 to 38.5 ms, with overlapping
quartiles and parse medians of 25.71 and 25.64 ms. Small overhead remains
possible. All runs preserved 243,000 outputs, including 30 nulls and 16,200 own
undefined values. These are synthetic inputs. The original cohort is
unavailable. CSV and TSV still download and scan all bytes.

### Per-file Parquet decode

[`289733fe7`](https://github.com/genome-spy/genome-spy/commit/289733fe7d741396fde3efb877c2f6957f1d34ee)
builds on #1035. The ordered projection helper serves the delimited header index
and the Parquet footer. Keep range requests for the existing keyed projection.
Use one normal download for inferred reads and skip decoding unneeded columns.
The public custom reader contract stays unchanged.

Replayed the [five-patient experiment](#other-formats-and-controls) using the
actual graph request. The five schemas have 1, 2, 2, 3 and 7 samples. Compared
full and inferred decodes against #1035, alternating 30 pairs of four after 12
warmups. With 80 extra columns per file, decoded width fell from 439 to 39
columns and median time from 2.057 to 0.546 ms per five files. Without extras
both decoded 39 columns and measured 0.141 and 0.149 ms. The earlier run
measured 0.148 and 0.141 ms. These are in-memory decode timings. They exclude
network latency.

All 4,050 outputs agreed, including five nulls and 270 undefined AF values. A
missing required name restored full width. Explicit ranges for the same columns
returned identical blocks but took ten requests and 278,635 bytes for 278,630
file bytes. A probe per file would double requests here. Review prompted a test
for the absence of the Range header, since a 200 response to a probe could also
count as a single download. Main and worker tests check decoded columns and
complete declarations directly at the reader. A resident worker source can have
an incomplete host debug snapshot.

The simplification pass reduced net production growth from 20 to 14 lines
(+32/−18). Tests passed across 118 suites (1,155 tests), along with Core type
checking, changed-file lint, formatting and release checks. The shared helper
left the TSV workload close to #1035 at 37.9 → 37.4 ms without extras and 157.0
→ 157.3 ms with 80 extras.

## Control reassessment

### 2026-12-27 · After the reader stack

Review #1034 → #1035 → #1036. Each contains the implementation, an independent
review follow-up and a simplification commit. Combined net production growth is
94 lines including declarations. The GitHub Node.js and preview workflows passed
on #1034. Both workflows filter PR base branches, so expect CI for the dependent
changes after retargeting. The two reader experiments above were run on
2026-12-27.

At `289733fe7`, seven of 305 tracked example JSON files use RegexFold. None sets
`skipRegex`. The [ONT](../../examples/core/lazy-data/na12878-ont-pileup.json)
and [BAM](../../examples/docs/examples/genomic-data/bam-read-alignments.json)
examples each have two `copyFields` lists. No grammar change.

- **skipRegex.** With one AF column and one extra note, removing the exclusion
  made the note public under `named`. Under `encoded`, retaining just sample and
  AF hid the difference. With `retain: "*"` it was visible again under either
  policy. An inclusive Project after the fold agreed in the closed two-field
  case. Prefer it for a known output schema. A regex exclusion can still
  preserve arbitrary new fields that do not match. Automatic pruning alone
  cannot express that contract.
- **copyFields.** Replayed the [ONT setup](#other-formats-and-controls) with
  both lists intact, removed, or replaced by a Project after each expansion
  listing the copied and generated outputs. Each phase checked counts and 102
  sampled internal rows across six tracks, excluding picking IDs. Original
  values agreed. Removing both lists widened the named output by 11 fields.
  Under encoded visibility no sampled fields changed.

Worker transfer in bytes from the in-process replay, excluding network I/O.

| Policy  | Operation    | Lists intact | Lists removed | Explicit Projects |
| ------- | ------------ | -----------: | ------------: | ----------------: |
| named   | Load         |   19,991,767 |    34,206,118 |        19,991,767 |
| named   | Pan 25 kb    |   12,367,131 |    20,019,602 |        12,367,131 |
| named   | Filter at 30 |   11,966,224 |    19,543,295 |        11,966,224 |
| encoded | Load         |    7,992,148 |     7,992,148 |         7,992,148 |
| encoded | Pan 25 kb    |    5,424,560 |     5,424,560 |         5,424,560 |
| encoded | Filter at 30 |    5,039,292 |     5,039,292 |         5,039,292 |

The explicit replacements require longer lists. With one CIGAR input and
`copyFields: ["chrom", "optional"]`, the missing optional column was omitted.
Project raised an invalid-field error under both policies. Recheck the examples
when deciding [#940](https://github.com/genome-spy/genome-spy/issues/940). Keep
optionality separate from that policy decision.

**Leading Project.** The keyed Parquet request is constructed before sharing.
The bound walk runs later and cannot replace that decision. Keep this early
optimization until an alternative preserves projection identity, independent
late readers, shared reads and range savings. No extension to more sequences.

## Field planning merges

### 2026-12-27 · Fixed reads and per-file projection

Squash-merged the reviewed stack into `master` in order.

- [#1034](https://github.com/genome-spy/genome-spy/pull/1034) →
  [`e10358e57`](https://github.com/genome-spy/genome-spy/commit/e10358e57d0c08c822cb039bd9839732bb3ec02b)
  shared the fixed field mapping.
- [#1035](https://github.com/genome-spy/genome-spy/pull/1035) →
  [`f75e602ef`](https://github.com/genome-spy/genome-spy/commit/f75e602efa35e2f9905112c1953b6b6d6f21af65)
  added composable delimited reads.
- [#1036](https://github.com/genome-spy/genome-spy/pull/1036) →
  [`39fc392c0`](https://github.com/genome-spy/genome-spy/commit/39fc392c0906cf4639f80acc383f06f8223c3dd1)
  added per-file Parquet decoding.

Both GitHub workflows passed for all three PRs. Each dependent branch replayed
only its own three commits onto the preceding squash merge. Range comparisons
showed unchanged patches. Core type checking, changed-file lint and formatting,
release checks and the focused suites passed again on each rebased branch (1,153
and 1,155 tests). The final tree matched the last tested head exactly. The
combined change adds 89 net production JS lines and five declaration lines.

Keep the declarations in place. The
[follow-up for transform authors](columnar-consistency-plan.md#field-declarations-and-two-lifetimes)
asks which facts an operator author actually has to state twice. Test future
simplifications against aliases, optional reads and the different lifetimes of
source and collector demand. Keep the existing controls and public policies. The
next independent investigation concerns Window and JoinAggregate across file
boundaries.

## Window and JoinAggregate

### 2026-12-27 · Group calculations across files

[`02b2d7947`](https://github.com/genome-spy/genome-spy/commit/02b2d794782ab4683325bb00c29c223b29a94791)
compared with `39fc392c0`. Window now evaluates the full facet before applying
explicit groups and sorting within each group. JoinAggregate uses the same
implementation. Keep the physical file on each block. No known specs depend on
the old resets. This is a patch fix. The transform docs explain how a file
identifier in `groupby` requests separate calculations.

Before the change, Collect interleaved values from two URLs and every row
received row number one. Both sample totals were split into individual values.
The headless regression now checks numbering, running sums and explicit
per-sample totals. Independent review checked stable ties, repeated visits,
empty files and metadata against single-block results. The review commit tests
legend provenance directly and covers repeated unkeyed selections in Window.
Simplification reduced the net change from −5 to −7 production lines (+11/−18).
All 1,155 tests in 118 focused suites passed, along with Core type checking,
changed-file lint, formatting of the edits and release checks.

**Timing.** Node 26.8.1, in-memory operators, 12 warmups and 35 alternating
pairs. Three runs per measurement, one for interleaved inputs. Values are median
milliseconds per run. Each file has a sample label, position and value. The
90,000 rows are either in one block or 300 files of 300 rows. The last two cases
interleave two 2,048-row files by position. Exclude upstream sorting. Check
unchanged results against the base. Where the scope changed, check the new
result against the base with one keyed facet spanning the same blocks. Those
timings compare different calculations.

| Workload                             |   Base |    Fix | Same result on original input |
| ------------------------------------ | -----: | -----: | ----------------------------- |
| Single file, row number and lead     |  1.020 |  1.026 | Yes                           |
| Single file, full group sum          |  0.938 |  0.931 | Yes                           |
| Sorted row number and lead by sample | 15.242 | 15.017 | Yes                           |
| Sum by sample                        |  2.906 |  2.812 | Yes                           |
| Global row number and lead           |  1.485 |  1.610 | No                            |
| Global sum                           |  1.457 |  1.350 | No                            |
| Interleaved row number and lead      |  7.704 |  2.597 | No                            |
| Interleaved sum by sample            |  5.423 |  2.454 | No                            |

**Peak memory.** Five fresh Node processes per case and revision. Median
whole-process peak RSS in MiB, including runtime and input. Used Uint32 sample
and value columns. At 90,000 rows in 300 files a six-row rolling mean went from
54.2 to 58.5 MiB. At one million rows in 100 files it went from 82.3 to 147.3
MiB. Row number and lead went from 84.3 to 113.8 MiB and a per-sample sum from
81.8 to 119.1 MiB at one million rows. The facet now holds row indexes and
temporary arrays for more rows simultaneously. Follow up by profiling the common
index, frame bounds and output allocation. Preserve support for unsorted groups,
ties and arbitrary selections.

**#1029 remains on hold.** Overlaid the eight files from `a9e86ad9a` onto the
fix in a temporary checkout. For A = [1, 3], B = [2], sort by position, filter
out 2 and sort again. In both keyed and unkeyed facets, ordinary arrays,
Float64, Uint32 and the two FlattenSequence implementations all produced row
numbers [1, 2], lead [3, null] and sums [4, 4]. However, self-Lookup with
`key: "pos"`, `fields: "mate"`, `values: ["pos"]`, `as: ["found"]` and
`mate = 4 - pos` changed in the unkeyed facet. The Float64 sort combined the two
A runs and found [3, 1]. Uint32 retained the empty B separator and found [null,
null]. Both keyed variants found [3, 1]. The Window PR leaves self-Lookup
unchanged. Resolve this separately together with repeated IDs in multi-file VCF
data.

## Self-Lookup scope

### 2026-12-27 · Missing mates after sorting

Temporary prototypes on
[#1038 at 02b2d7947](https://github.com/genome-spy/genome-spy/commit/02b2d794782ab4683325bb00c29c223b29a94791).
The only tracked example using `from.source: "input"` is
[HCC1954](../../examples/docs/examples/genomic-data/hcc1954-sv-cnv.json), with
one VCF. The multi-file cases below use synthetic records. They demonstrate
possible outcomes, not known usage.

Adapted the [VCF test](../../packages/core/src/data/transforms/lookup.test.js)
to use two pairs of breakends with the same IDs in both files. Positions were
101 and 202 in A, 151 and 252 in B. Ran in input order and after Collect sorted
by POS, both on the main thread and through the in-process worker transport.
Each run fetched two mock responses. Both execution paths agreed.

- **Current contiguous runs.** All mates resolve in input order. After sorting,
  A B A B gives four nulls even with explicit patient keys.
- **File identity.** Group unkeyed blocks by `block.file`, prepare one index at
  a time, then return extended blocks in input order. Sorted mate positions were
  202, 252, 101 and 151. Keyed facets keep a single index across files.
- **Whole facet.** IDs alone raise a duplicate error. A URL template
  `{patient}.vcf` attaching `patient`, with `key: ["patient", "ID[0]"]` and
  `fields: ["patient", "INFO.MATE_ID[0]"]`, recovers all four matches. Plain URL
  arrays and `urlsFromFile` supply no such field. Template values are
  URL-encoded, so arbitrary paths cannot simply become template values. Attached
  fields also disable the eager columnar read path.
- **Silent mismatch.** Keep only the first breakend in A and the second in B. A
  whole-facet index on ID returns 252 and 101 without a duplicate error. This is
  correct for shards of one sample and wrong for unrelated patients. File
  identity or an explicit patient key keeps the two patients unmatched. A
  fallback triggered by duplicate keys cannot distinguish these cases.
- **Omitted values.** Lookup derives copied fields from the first row. With
  reciprocal references and disjoint extra fields, a whole-facet lookup tried to
  read a missing field. A field present only on the later row was silently
  excluded from copying. This already occurs within keyed facets. Use explicit
  `values` and `as` for known fields until the intended handling of
  heterogeneous records is settled.

**Storage sensitivity.** Extended the [#1029 probe](#window-and-joinaggregate)
with `end = pos + 3`, sample as the element and position as the set, and a
two-node tree with parent 1 and child 3. Changing Float64 to Uint32 on the
unkeyed input changed all four remaining users of the partition iterator.

| Transform       | A combined             | A separated by empty B           |
| --------------- | ---------------------- | -------------------------------- |
| Self-Lookup     | Mates 3 and 1          | Two nulls                        |
| Coverage        | Depth 2 on [3, 4)      | Two overlapping spans of depth 1 |
| SetIntersection | One degree-two profile | Two degree-one profiles          |
| Dendrogram      | Edge 1 to 3            | Invalid leaf index for node 1    |

Grouping by file identity in first-appearance order restored all four results at
both widths. Keyed controls agreed throughout. The shared prototype passed 75 of
78 focused existing tests. One Lookup and two Dendrogram cases expect the same
keys to be reusable in separate runs of the **same** file. They now fail
duplicate checks. Changing that contract needs a deliberate decision. The
prototype leaves files distinct even if they belong to the same patient. If
adopted, check ordering of reduced outputs and file identity across worker
messages before reconsidering #1029.

**Lookup cost.** Node 26.8.1, 90,000 synthetic rows, one block per file before
sorting. String IDs were unique for single keys and repeated per sample for
tuples. Each row referenced its adjacent partner by ID and copied a numeric
position. Checked every result outside the timed interval. The interleaved case
sorted adjacent pairs into 45,000 runs before timing, preserving correct matches
even on the baseline. Values are median milliseconds / median peak process RSS
in MiB including input. Rotated variants over three fresh processes with five
warmups and nine timed calls each (two and five for interleaved). Measured RSS
separately over five fresh processes with one call each.

| Workload                         | Contiguous runs | File identity | Whole facet |
| -------------------------------- | --------------: | ------------: | ----------: |
| One file, ID                     |      6.08 / 103 |    5.98 / 103 |  6.01 / 103 |
| 300 files, ID                    |       5.54 / 89 |     5.63 / 89 |   7.60 / 93 |
| 300 files, sample and ID         |       9.76 / 91 |     9.80 / 91 | 16.79 / 157 |
| 300 files, interleaved pairs, ID |     83.03 / 177 |   82.09 / 175 | 78.66 / 183 |

The file prototype stayed close to baseline on these inputs. The largest
increase came from holding one tuple index across all files. These measurements
exclude I/O, parsing and rendering. They do not bound the cost of indexing a
single large file split across many runs.

### 2026-12-27 · Facet scope selected

The user wants multi-sample structural variant VCFs to work and accepts the cost
of explicit sample keys. Keep physical files for loading and provenance. Choose
facet-wide self-Lookup directly and skip the intermediate file-identity
prototype. The transform already receives the complete facet on both execution
paths. No loader, worker protocol or field-planning changes are needed.
Splitting an input into shards should preserve matches. Independent call sets
must supply an identifier or occupy separate facets. The 1.4.0 guide promises
separate unfaceted file indexes, so document the migration and the risk of
silent matches.

## Facet-wide self-Lookup

### 2026-12-27 · Implementation and review

[Feature branch at a063433f1](https://github.com/genome-spy/genome-spy/commit/a063433f10757b0775e165df82205fbd92b37f6b)
against master `39fc392c0`. Use the shared Lookup operator. Prepare one index
for all blocks in the facet and extend them in input order. The user chose a
patch with explicit migration guidance. Previously independent files can now
match or conflict. Add a sample or call-set identifier on both sides when
records belong to independent sets.

Three regressions failed before the change and passed afterward. They cover two
interleaved VCFs with reused IDs, consecutive Coverage spans and a forward
reference between files. Existing keyed-facet tests cover isolation and replay.
Keep the Dendrogram test about retaining an empty boundary without relying on
Lookup to infer that boundary. Independent review prompted a missing-mate
isolation test and clarified first-row inference when `values` is omitted.
Specify shared fields explicitly for heterogeneous files.

The [scope experiment](#self-lookup-scope) identified a large increase in peak
memory for composite keys. Allocate child maps only on insertion below a prefix.
Leaves hold the match without an empty map. A second review checked three-field
keys, duplicates, misses and empty foreign tables. This affects both indexes
without changing foreign lookup semantics.

Repeated the earlier 90,000-row lookup benchmark with checked output and the
same timing and RSS protocol. The baseline Lookup is identical on master and the
Window branch. Values are milliseconds / peak process MiB.

| Workload                 |      Master | Whole facet before trimming |       Final |
| ------------------------ | ----------: | --------------------------: | ----------: |
| 300 files, sample and ID |   9.81 / 91 |                 16.18 / 157 | 13.05 / 105 |
| One file, sample and ID  | 18.37 / 138 |                 17.71 / 138 | 13.97 / 108 |
| 300 files, ID            |   5.67 / 89 |                   7.55 / 93 |   7.42 / 93 |

Local checks passed for 1,103 dataflow and facet tests, Core types, changed-file
lint and formatting, and both release checks. Existing notes keep the overall
release minor. A temporary main-thread and in-process worker probe verified 16
combinations of sample keys, sort order and missing mates, including expected
duplicate errors. In the #1029 probe, both position widths returned mates 3 and
1 with and without a facet key. Keep #1029 on hold for the other three consumers
after the Window and Lookup changes.

## Remaining file partitions

All three operators receive complete facets. SetIntersection and Dendrogram run
on the main thread. Coverage is also available in workers. Reuse each operator's
existing keyed path. A reduction emitting a combined summary cannot attribute it
to one physical file. Dendrogram edges still copy fields from individual child
nodes. Preserve those schemas for RegexFold. Keep Coverage's explicit chromosome
groups and facet semantics. The v2 proposal #768 would replace the chromosome
API on both coverage transforms and is outside this fix. Measure the larger
working sets and check a combined candidate before revisiting #1029.

### SetIntersection across files

Branch `codex/set-intersection-facets` at `3275240fa` against `39fc392c0`. Use
one membership index per facet. Retain the facet metadata and omit a file
attribution on the combined profile table. Review prompted separate unfaceted
and keyed checks of set order and distinct counts. Conflicting memberships now
fail across files. The sparse case prompted reusing a bit buffer and reading
membership from the profile key. A second review checked dense and sparse
inputs, including repeated elements and degree zero. 25 focused tests, Core type
checking, changed-file lint and release checks passed. Use a patch with explicit
migration guidance as for self-Lookup.

Benchmarks for these three changes use Node 26.8.1. Rotate old and new operators
over three fresh processes each. Report median process medians of nine calls
after five warmups, excluding input packing and checking output outside the
timer. Measure median peak process RSS separately in three fresh processes per
revision, one call after GC, including inputs.

90,000 memberships for 30,000 elements. A single block with 12 sets took 10.82 →
10.44 ms, 81 → 81 MiB. With 300 files sharing those sets the output changed from
14,400 rows to 48 and cost 10.00 → 10.65 ms, 58 → 73 MiB. With a different set
per file the combined table must include non-memberships. Output grew from 300
rows to 90,000, taking 5.24 → 47.23 ms and 57 → 76 MiB. Before simplification
the latter took 70.34 ms and 93 MiB. Use distinct facets for independent
analyses. The multi-file comparisons measure different output requirements.

### Dendrogram across files

Branch `codex/dendrogram-facets` at `27e95b1f3` on #1039, which changes the
previous self-Lookup test. Both tree scales accept cross-file parents. Only an
unfaceted tree can publish a domain. A second root or repeated ID across files
now fails normal tree validation. Remove synthetic empty edge blocks and the
extra array of input rows. The reviewer prompted a direct unfaceted Dendrogram →
RegexFold check for the child file schema. 38 tests passed along with types,
changed-file lint and release checks.

Compared a 12,000-node star in one file and split across 40 files in one keyed
facet. Verified all 11,999 parent links in input order. The initial
fresh-process comparison was 6.48 → 6.84 ms and 6.30 → 6.52 ms, with 70 → 70 and
71 → 72 MiB peak process memory respectively. The small timing difference did
not persist over 32 alternating pairs after 12 warmups in each of three
processes. Median times were 6.13 → 6.13 ms and 6.27 → 6.22 ms. Unfaceted split
trees have no equivalent valid baseline.

### Coverage across files

Branch `codex/coverage-facets` at `86cda81c1` on #1039, which also changes the
two-file regression. Sweep all blocks of each facet, resetting at chromosome
changes. Reject decreasing starts and chromosomes that reappear. For
individually sorted inputs, sort the combined rows using Collect. Use separate
facets for independent tracks. No new grouping vocabulary.

Review identified a trailing zero-depth span after cancelling opposite weights
from two files. The regression included an uncovered gap. Skip zero depth in the
sweep callback, coalesce only touching spans on the same chromosome, and fill
labels by chromosome. Keep single-string labels in a dictionary. The follow-up
review compared 4,000 randomized inputs with a direct calculation. Tests include
weighted overlaps, touching chromosomes, worker execution after sorting and App
sample summaries. 75 targeted tests, Core types, changed-file lint and release
checks passed. Use a patch as for the other changes.

Measured 90,000 disjoint one-base intervals on a single chromosome, with
one-base gaps. Checked each start, end and depth. Single file 3.01 → 2.02 ms, 78
→ 78 MiB. Across 300 sorted files 3.30 → 2.01 ms, 69 → 66 MiB. These comparisons
cover output-heavy input with a short active queue. They do not measure deeply
overlapping intervals.

### Combined facet verification

#1040 targets master and passed GitHub CI. #1041 and #1042 target
`codex/self-lookup-facets` because both touch tests updated in #1039. The
Node.js workflow only runs for PRs targeting master or main. Move the two
dependent PRs to master after #1039 lands and run fresh CI. After a squash
merge, rebase only their own commits above `a063433f1`.

Combined #1038 (`02b2d7947`), #1039 (`a063433f1`), #1040 (`3275240fa`), #1041
(`27e95b1f3`) and #1042 (`86cda81c1`) locally. No callers of
`iterateFilePartitions` remained. Local cleanup commit `4cfa9d980` on
`codex/verify-facet-partitions` removes the iterator and corrects the
`Block.file` comment. No individual PR base contains all five changes yet. Do
not merge the verification branches. The five PRs remove 47 net production
JavaScript lines against `39fc392c0`, or 68 with the cleanup.

Also merged #1029 (`a9e86ad9a`) locally on `codex/verify-facets-sequence`. On
this combined revision, 1,126 tests passed across Core data, facet dataflow,
Dendrogram and App sample merging. Core type and both release checks passed. The
fixed release group remains minor with the existing fragments. For the
[sort, filter and sort case](#self-lookup-scope), verified both keyed and
unfaceted input using actual FlattenSequence implementations. Float64 still
produced A and Uint32 produced A, empty B, A. Both returned row numbers 1 and 2,
lead 3 then null, sums of 4, mates 3 and 1, depth 2 on [3, 4), profile 11 of
degree two and one edge from 1 to 3. No known storage blocker remains on the
combined revision. The isolated #1029 base still has the old behavior.

### Facet merges

Squash-merged on `master` after Node.js CI and the site preview passed for each
final PR head.

- [Self-Lookup #1039](https://github.com/genome-spy/genome-spy/pull/1039) in
  [`73a7f7c37`](https://github.com/genome-spy/genome-spy/commit/73a7f7c37758b2ae799b8126403ca4aa63f3a60b).
- [Window and JoinAggregate #1038](https://github.com/genome-spy/genome-spy/pull/1038)
  in
  [`871bf4967`](https://github.com/genome-spy/genome-spy/commit/871bf49675b15267e333b1057292d53ef2645089).
- [SetIntersection #1040](https://github.com/genome-spy/genome-spy/pull/1040) in
  [`0483cafeb`](https://github.com/genome-spy/genome-spy/commit/0483cafebcbd10d07e55527cd4377e165f4a26b9).
- [Dendrogram #1041](https://github.com/genome-spy/genome-spy/pull/1041) in
  [`e002db9c1`](https://github.com/genome-spy/genome-spy/commit/e002db9c113cc52b0fc27b3d7840be888d4ad04d).
- [Coverage and iterator cleanup #1042](https://github.com/genome-spy/genome-spy/pull/1042)
  in
  [`db8bc7d8d`](https://github.com/genome-spy/genome-spy/commit/db8bc7d8dc61d808d60dffa1f0f6d482683ad0bb).

Retargeted the two dependents before merging #1039. Rebased just their own
commits onto master, first #1041 and then #1042. Both range comparisons were
unchanged. Included the cleanup from `4cfa9d980` in #1042 after verifying there
were no callers left. The combined result removes 68 net production JavaScript
lines relative to `39fc392c0`.

The
[Dataflow guide](https://github.com/genome-spy/genome-spy/blob/master/docs/grammar/dataflow.md#multiple-files)
now explains multiple files. Both loading guides link to it. Compared with the
five original PRs, the six transform pages are 71 lines shorter. Each changeset
retains its migration guidance. The interleaved VCF test remains.

The final candidate differed from the local combined check at `4cfa9d980` only
in Markdown and specification comments. Without #1029, 1,122 focused tests
passed across 114 files. Core type checking, release checks and the diff
whitespace check passed. The fixed release group still targets a minor release.
#1029 awaits a rebase and CI. The sparse layout question in #1030 remains open.

### Sparse RegexFold after the coordinate rebase

Rebased #1029 onto `db8bc7d8d`. All three patches compared equal. The final tree
at `0a9c0b198` differed from the local combined check at `26fc67bc6` only in
docs and specification comments. All 1,126 focused tests, Core type checking and
both release checks passed. Node.js CI and the site preview passed. Hold #1029
for the sparse case below. The fixed group still targets a minor release.
Rechecked Window, JoinAggregate and self-Lookup after sorting, filtering and
sorting again with keyed and unfaceted inputs. Both widths agreed.

**Timing.** Repeated the [sequence measurement](#flattensequence-positions)
against `db8bc7d8d` with the same inputs and materialized row equality checks.
In three runs, reversing module load order for the middle one, the median for
2,048 × 64 integer bases went from 2.96–2.99 ms to 2.59–2.68 ms. Fractional
starts varied from 1.4% slower to 3.7% faster. For 65,536 single bases the one
repeat gave 2.83 → 2.54 ms for integers and 2.94 → 2.38 ms for fractions.

**New counterexample.** Use two blocks without file descriptors, with positions
[1, 3] and [2]. Give each row sequence A and the first row of each block a
measure `s1`. FlattenSequence using the position as start, sort on position,
filter out 2, sort again, then RegexFold on `^(s[12])$`. The result for the row
at 3 depends on its fields.

| Row at 3        | Float64, one selection | Uint32, two nonempty runs |
| --------------- | ---------------------- | ------------------------- |
| `s2: 3`         | s1 with undefined      | s2 with 3                 |
| Neither measure | s1 with undefined      | No matching columns error |

Both outputs have the same positions. The difference comes from
[RegexFold](../../packages/core/src/data/columnar/transforms/regexFold.js) using
the block itself as a cache key when `file` is absent. The generic sort reunites
the selections over shared storage. The Uint32 sort preserves the existing order
and leaves the empty run between them. The fileless example is an engine-level
fixture. The usual source publication path attaches a file descriptor. With a
descriptor per input block both widths lose s2.

**#1030.** Ran the same sparse cases on master and `2454fe03b`. Grouping
`{g: "a", s1_AF: 0.1}` and `{g: "b", s2_AF: 0.2}` from a shared file by g works
on the PR. Within a single facet, reversing the input still changes which sample
disappears. An inherited ID appearing only on row two disappears too. AF on the
first row and DP only on the next raises a false missing-pattern error. Testing
the facet boundary alone misses these cases.

**Controls.** Two-row TSV and Parquet inputs with s1_AF, s1_DP, s2_DP and an
unrelated field gave four rows on an AF-only read. Excluding s2_DP with Project
before folding left two. Both readers skipped the unrelated field. For the
[synthetic patient cohort](columnar-consistency-plan.md#patient-cohort-checks),
used TSV with a header request for p, Q and both measure patterns. Matched all
243,000 positions, sample labels and AF values plus 900 facets for both zero and
80 extra annotations, with and without a position sort before folding. The sort
interleaved 300 blocks into 81,000. These checks cover correctness only. They
use synthetic inputs and direct operators.

**Candidate rule.** A temporary reference calculation with `hasCell` took the
union of samples present on each row across AF and DP before choosing AF for
output. Explicit zero, null and undefined count. No matching fields on one row
yield no samples for that row. For positions 1, 3, 4, 5 and 6 after the filter,
the expected labels were s1, s2, both, none and s3. All 16 combinations of
widths, keyed or unkeyed facets, file descriptors and splitting the input
passed. This checks membership only. Before implementation, settle validation
scope, ordering and the existing short-column test that pads missing samples. No
production RegexFold code changed.

**Order matters too.** For row one with s2_AF and row two with s1_AF then s2_AF,
iterating the local column names yields s2, s1 on row two when packed together
and s1, s2 when split. Keep one ordered vocabulary across chunks. Test changes
to selections, including an unseen first row, since packing loses the original
key order of each individual record.

### Tabular inputs and sequence positions

The maintainer clarified that records within one input file have the same
top-level fields, including JSON records. Files may have different headers. The
[FileBatch contract](../../packages/core/src/types/flowBatch.d.ts) already
requires homogeneous fields. The earlier sparse reproduction omitted fields
within one input. It establishes no reason to delay #1029 under this contract.
The #1030 test makes the same assumption. Keep the fixed-width fold and retire
the proposed per-row sample discovery. No reader validation or change to nested
field semantics is implied.

Compared `db8bc7d8d` and the rebased #1029 at `0a9c0b198` using parsed JSON.
Input A has positions 1 and 3, s1_AF (null then 0.3), s1_DP and s2_DP. Input B
has position 2, s3_AF (zero) and s3_DP. Expanded one base per row, sorted,
optionally removed 2 and sorted again, then folded AF and DP requesting AF.
Checked the exact positions, labels and values. The DP-only sample remained in
both A rows. All 32 combinations passed across both widths, with and without
file metadata, split and unsplit A, keyed and unkeyed facets and both filtering
cases. The earlier TSV and Parquet checks remain applicable. The PR head passed
Node.js CI and the site preview. Squash-merged
[#1029](https://github.com/genome-spy/genome-spy/pull/1029) as
[`85440343d`](https://github.com/genome-spy/genome-spy/commit/85440343d7f3658ea8569523466d8a97bcb5a89c).
Verified the merged tree matches the tested head.

### Tabular input documentation

Published the
[Data Input clarification](https://github.com/genome-spy/genome-spy/commit/e306f9ae6cfad153fe71a50ed8918263a9e6665a)
and closed [#1030](https://github.com/genome-spy/genome-spy/pull/1030) without
merging. The existing per-file RegexFold behavior remains in place. No runtime
validation was added.

### Derived field origins

[Implementation](https://github.com/genome-spy/genome-spy/blob/1d30e94e4e335d214a1ed41800c29a0bfd53a53c/packages/core/src/data/columnar/derivedFields.js)
and
[operator guide](https://github.com/genome-spy/genome-spy/blob/1d30e94e4e335d214a1ed41800c29a0bfd53a53c/packages/core/src/data/columnar/README.md#transforms)
at `1d30e94e4` against `e306f9ae6`. The binding already walks the primary path
when checking retained fields. On empty input, RegexExtract and Window stopped
that walk even when Project had ruled out the requested field. Both new
regression cases failed on master. The main-thread case traces an empty
published table through RegexExtract and Formula. The worker case checks that
Window restores one excluded field and still rejects another. JoinAggregate uses
the same Window factory. RegexExtract remains main-thread only.

Operators supply the written roots and reads once. The helper uses the same set
of writes for origin checks and dictionary hints. The graph still handles fixed
and collector demand separately. Expansion, Identifier and foreign Lookup keep
the lower-level mapping and their own rules. No change to public syntax, replay
policy, source reads or row processing.

Independent review found no blocking issue. Reused the helper for Linearize and
strengthened the worker case to cover regeneration. The final pass reused the
projection type and Formula output list. Net +6 production JS lines (+21/−15)
excluding comments, tests, blank lines and declarations. The initial data and
debug run passed 1,108 tests. After review and trimming, 117 focused tests
passed. Core TypeScript, changed-file lint, formatting and release checks
passed. The Core fix has a patch changeset. The fixed release group remains
minor. No throughput benchmark was needed because the changes affect operator
construction and retained field validation only.

[PR #1043](https://github.com/genome-spy/genome-spy/pull/1043) passed Node.js CI
and the site preview at `1d30e94e4`. Worker support for RegexExtract is a
separate opportunity. It currently uses the host switch. Its field locator and
string pattern fit the shared factory. Check captures, skipped inputs and
authored diagnostics on both paths before enabling it.

## Portable table transforms

Workers rejected RegexExtract, JoinAggregate, FlattenDelimited,
FlattenCompressedExons, CategoricalCoverage and SetIntersection before
construction. All six can travel as authored and use the same field locator. The
[shared factory](https://github.com/genome-spy/genome-spy/blob/622f8a1f834a14f3ce3462ddd66ff7e391da0c1a/packages/core/src/data/portableOperator.js)
now handles them. Window already accepts a typed JoinAggregate spec.

The in-process worker fixture reproduced three failures before the change. Both
paths now agree on expanded exon coverage, totals by set and the location of a
missing JoinAggregate field. Independent review prompted a check that profile
size contributes to totals without crossing the worker boundary. The
simplification removed a spec copy and shortened the fixtures. Net production
JavaScript shrank by one line. No row loop changed.

All 152 focused tests passed, along with Core type checking, dependency checks,
lint, formatting and release checks. The user guide lists the new options. The
Core changeset requests a minor release.

## Closed reducer outputs

A filter that removed all rows let `encoding.retain` keep an input that
CategoricalCoverage or SetIntersection discards. Both cases failed before the
fix.
[CategoricalCoverage](https://github.com/genome-spy/genome-spy/blob/b3870bcce141b1ed599672178ba9fbf7183e08a0/packages/core/src/data/columnar/transforms/categoricalCoverage.js)
uses its validated output names.
[SetIntersection](https://github.com/genome-spy/genome-spy/blob/b3870bcce141b1ed599672178ba9fbf7183e08a0/packages/core/src/data/columnar/transforms/setIntersection.js)
derives the names once from its column allocator with length zero. Neither
change affects input demand, row loops or column types.

Independent review suggested retaining the field actually read as category or
set. The test now checks that this input is absent and a renamed coordinate is
valid. Sharing the interval spec removed eight test lines. Net production
JavaScript grew by six lines. All 74 focused tests, Core type checking, lint,
formatting and release checks passed. The changeset requests a patch.

A temporary Inspector check before the first block confirmed complete output
lists, including renamed coordinates, chromosome and category outputs. A graph
check confirmed that Project's last duplicate alias wins in data and dictionary
hints, escaped dots remain literal, and nested or missing fields stop hints.
Keep Project unchanged. Local merge checks found no conflicts with #1043 or
#1044.

## Worker and schema verification

[PR #1044](https://github.com/genome-spy/genome-spy/pull/1044) passed
[Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52171618196)
and the
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52171618152).
[PR #1045](https://github.com/genome-spy/genome-spy/pull/1045) passed
[Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52171940853)
and the
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52171940986).
GitHub reported both mergeable against master at `e306f9ae6`. Either can land
first. Neither depends on #1043.

## Replay after the last unit detaches

Squash-merged
[#1043](https://github.com/genome-spy/genome-spy/commit/167f62a80c4c8b51cc8023519fd18911912282d4),
[#1044](https://github.com/genome-spy/genome-spy/commit/cd2042e2d00b952b26326d97c08a09d15ab4abbc)
and
[#1045](https://github.com/genome-spy/genome-spy/commit/ba5f7e1b98be3c6884f0459588658f4101232857).
Investigated the combined revision `ba5f7e1b9`.

An encoded concat expands `{ sequence: "AC", patient: "P1", spare: 42 }` with
FlattenSequence. Its only mark retains `pos`. Remove that mark and insert a
facet on `patient` with `header: null` and a hidden point mark. The facet fails
with an invalid field error listing only `pos` and `sequence`. An empty layer
inside the facet also fails. A visible child, keeping the original mark, or
using the default named policy each avoids the failure.

[Graph planning](https://github.com/genome-spy/genome-spy/blob/ba5f7e1b98be3c6884f0459588658f4101232857/packages/core/src/data/columnar/graph.js#L338-L387)
derives the rule from the presence of any field callback. The
[facet collector](https://github.com/genome-spy/genome-spy/blob/ba5f7e1b98be3c6884f0459588658f4101232857/packages/core/src/data/columnarViewBinding.js#L562-L566)
has no such callback. After the last unit detaches, planning skips the expansion
rule and reuses a narrow cache despite wildcard demand. In a direct graph, even
a callback on an unrelated source could trigger the original narrowing. Removing
it and adding a full reader left two fields missing.

A temporary prototype chose the policy at graph construction from the host
context or the worker's existing terminal requests. All five facet cases and
three worker controls passed. On master the two facet failures returned. The
worker controls exposed a published expansion after a summary under encoded,
named and wildcard requests. All three recovered the patient and spare fields
without resending the table on both revisions.

At the runner level, a dormant encoded request with a named first subscriber
initially copied extra fields on master. The prototype avoided that copy. Normal
placement activates projected readers up front in the cases tested. Treat this
ordering as a runner check, not a demonstrated user-facing worker bug. Keep the
existing reservation rule for workers without encoded requests. The probes were
removed. The first fix should cover the view mutation and preserve existing
operator declarations.

## Stable field planning

[The fix](https://github.com/genome-spy/genome-spy/blob/5897b0fdb2e9f56f3cfbe9399343d3c79c38cd46/packages/core/src/data/columnar/graph.js)
makes collector projection an option at graph construction. The host chooses
from its public field policy and the worker from all terminal requests. A
callback only supplies demand. Source requests, transform declarations and the
reservation of unprojected worker exports stay unchanged.

Before the fix, inserting a facet after the last unit detached raised an invalid
field error. The headless test now verifies the patient facet ID. A worker
runner with a named summary and a delayed encoded detail request read the
inherited column twice before the detail subscribed. It now reads it zero times
for the summary, then returns both values for the detail. This ordering
exercises the runner contract. It has not been observed in a view. A separate
direct graph check recovered all inherited columns with or without a callback on
an unrelated source.

Independent review prompted a regression test for the conservative default and a
comment explaining the choice of expansion in the worker case. The
simplification uses one rule for deciding whether to plan widths and for mapping
field requests. It also trims the facet and graph fixtures. Production
JavaScript grew by six lines. No transform loops changed.

All 169 focused tests passed, including worker, graph, public record, facet and
expansion tests. Core type checking, lint, formatting and release checks passed.
The changeset requests a Core patch.

## Field planning verification

[PR #1046](https://github.com/genome-spy/genome-spy/pull/1046) passed
[Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52174623994)
and the
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52174624125).
GitHub reported the reviewed branch mergeable against master at `ba5f7e1b9`.

## Expansion field origins

After
[#1046 merged](https://github.com/genome-spy/genome-spy/commit/d3af4dd38e7b59123402ceffa843624ba63d5e2f),
the host and worker still accepted missing retained fields on empty tables after
expansion. Both regression cases failed at that revision. The host now traces a
typo back through Fold, sequence, delimited and list expansions to Project. The
worker accepts names recreated by CIGAR expansion and Window and rejects a name
neither restores.

[Expansion declarations](https://github.com/genome-spy/genome-spy/blob/19443fe0aa10d362a39ff71382b46ed0e27714d5/packages/core/src/data/columnar/transforms/expandBlock.js)
reuse
[the field origin and projection rules](https://github.com/genome-spy/genome-spy/blob/19443fe0aa10d362a39ff71382b46ed0e27714d5/packages/core/src/data/columnar/derivedFields.js).
Fixed reads and reserved exports keep their previous mappings. Fold can still
omit inherited columns under either policy, while only active collectors can
narrow its parent. The
[author guide](https://github.com/genome-spy/genome-spy/blob/19443fe0aa10d362a39ff71382b46ed0e27714d5/packages/core/src/data/columnar/README.md#transforms)
distinguishes inherited fields from partial output schemas.

Independent review led to a shared helper and a mismatch score check. A
temporary version that treated every other mismatch field as inherited
incorrectly rejected `baseQuality` after Project excluded that input name. The
transform can generate the score from `qual`. Keep its mapping separate. The
simplification reused output sets and shortened the regression fixtures.
Production JavaScript grew by six lines.

Compared 12 configurations with `d3af4dd38` using wildcard, empty and finite
demand. Fixed and collector inputs, preserved fields, added and generated fields
and dictionary hint mappings matched. The comparison covered both Flatten forms,
delimited and exon expansion, sequence expansion, Fold and CIGAR and mismatch
expansion with omitted, empty and nonempty copy lists. All 218 focused tests,
Core type checking, lint, formatting and release checks passed. No row loops or
column representations changed. The changeset requests a Core patch.

## Expansion verification

[PR #1047](https://github.com/genome-spy/genome-spy/pull/1047) passed
[Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52245148556)
and the
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52245148428).
GitHub reported the branch mergeable against master at `d3af4dd38`.

## Lookup and Identifier field declarations

Squash-merged
[#1047](https://github.com/genome-spy/genome-spy/commit/1fedab169bd5abdfb55fe5f98a3c6c09e168324d).
At that revision an empty Project followed by a foreign Lookup copying `cost` as
`price` allowed both names in `encoding.retain`. The new regression case
reproduced this before the fix.

[Lookup](https://github.com/genome-spy/genome-spy/blob/378780ac93f4de07f3eef18def62d653e1ebc6bd/packages/core/src/data/columnar/transforms/lookup.js)
now declares explicit aliases and inherited fields with the same helper as
expansions. It preserves any primary column with an output name for collision
checks. Self-lookups and inferred outputs still need the full input.
[Identifier](https://github.com/genome-spy/genome-spy/blob/378780ac93f4de07f3eef18def62d653e1ebc6bd/packages/core/src/data/columnar/transforms/identifier.js)
declares its ID and conditional read together. The
[worker](https://github.com/genome-spy/genome-spy/blob/378780ac93f4de07f3eef18def62d653e1ebc6bd/packages/core/src/data/worker/tableRunner.js)
adds the grant protocol to the host operator, avoiding a second list of
properties to forward.

Independent review prompted a positive case for inferred foreign fields and a
shared default for collector-only projection. The simplification grouped
Lookup's eligibility and collision rules and removed six net production
JavaScript lines relative to master. The row loops and ID allocator are
unchanged.

All 217 focused tests passed along with Core type checking, lint, formatting and
release checks. Compared fixed and collector inputs, optional fields, outputs
and dictionary hints against `1fedab169` for ten foreign and self Lookup
configurations and both Identifier modes. All matched. Temporary headless checks
on the host and in-process worker confirmed that both `cost` and the private ID
stay unavailable when only `price` is added. The changeset requests a Core
patch.

## Adaptive reads during debounce

Reproduced an obsolete BigWig publication with temporary headless tests during
#1048 verification. No source changes are included in that PR. The
[interval source](https://github.com/genome-spy/genome-spy/blob/1fedab169bd5abdfb55fe5f98a3c6c09e168324d/packages/core/src/data/sources/lazy/intervalUrlSource.js#L222-L229)
cancels fixed windows that stop covering the viewport. An adaptive request has
no fixed window, and a new domain only queues the next debounced request.
[BigWig](https://github.com/genome-spy/genome-spy/blob/1fedab169bd5abdfb55fe5f98a3c6c09e168324d/packages/core/src/data/sources/lazy/bigWigSource.js#L71-L104)
can finish and publish the previous resolution in the meantime.

Using
[the mocked BigWig reader](https://github.com/genome-spy/genome-spy/blob/1fedab169bd5abdfb55fe5f98a3c6c09e168324d/packages/core/src/data/sources/lazy/bigWigSource.test.js)
with a 50 pixel axis and 200 ms delay, accept [0, 1000], then request [0, 100].
Hold the fine read until the domain returns to [0, 1000]. Release it before the
next timer. At 199 ms the readout shows the fine score (fixture marker 99)
instead of the accepted wide score (3). At 200 ms the reader starts an
unnecessary third fetch and restores 3. Both domains use the same minimum window
size, so coverage alone is insufficient.

Both debounce modes failed on the local reader with and without a metadata
parameter. With metadata, the obsolete result caused a second publication before
the timer. Both modes also failed with the in-process worker reader without
metadata. This fixture collects the packed result directly. Check resident
storage and FigWig separately before generalizing the fix. The temporary probes
were removed.

## Lookup and Identifier verification

[PR #1048](https://github.com/genome-spy/genome-spy/pull/1048) passed
[Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52247539349)
and the
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52247539281).
GitHub reported the branch mergeable against master at `1fedab169`.

## Adaptive window freshness

2026-12-28

[Lookup and Identifier merged](https://github.com/genome-spy/genome-spy/commit/0a448458cf9f00b8ff4392102b67e443c6401f2b).
At that revision the stale BigWig probe failed in both debounce modes. A
worker-resident FigWig result also replaced the accepted coverage before the
timer fired. The
[fix](https://github.com/genome-spy/genome-spy/commit/76029557be85ad181f0212aa4b5ac89694f258a5)
registers coverage and resolution as soon as the reader has its header. A
covered pan reuses the pending read. Each BigWig file must keep its reduction
level. FigWig shares its bin and source test with published results.

Review exposed a second race. Aborting a newer read marked a still-processing
accepted window complete. Reproduced it with a held transform response,
separated cancellation from processing state and simplified the predicates.
Verified stale failures, metadata, resident acceptance, reuse and fixed windows.
All 76 focused tests, Core type checking, lint, formatting and release checks
passed. Net +21 production JavaScript lines. Core patch.

Node 26, alternating base and candidate with a held BigWig reader, 4 warmups
then 11 trials of 4,000 viewport events. Both reads stayed live and published
the same interval. Median microseconds per event for one file fell from 0.119 to
0.031 on covered pans and 0.130 to 0.042 on small zooms. With 300 mocked files,
pans fell from 0.131 to 0.038. Small zooms within one reduction level cost 0.717
(middle half 0.713–0.723) versus 0.116 (0.114–0.130). Checking all 300 levels
adds about 0.6 microseconds on that stress case. Keep the straightforward
comparison. These times exclude I/O and drawing.

## Shared reader publication

2026-12-28

[Implementation](https://github.com/genome-spy/genome-spy/commit/37808a2d6c48f334549d7a291fbde5f5e40e3075).
URL, Sequence, Tabix and single-axis readers now stage local files and worker
tickets with one protected operation. The source retains control of reset
timing, validation and metadata. URL staging can fail before completion. Keeping
completion separate prevents a downstream failure from triggering a second
submission. Existing publication, fallback and worker APIs are unchanged.

Review separated top-level acceptance from the ordered file loop and protected
the accepted ID and status from option overrides. Simplified the options and
removed seven net production JavaScript lines. The two-file Tabix integration
case now compares worker coverage with accepted metadata. All 321 source and
eager worker tests, Core type checking, lint, formatting and release checks
passed. No changeset or benchmark for this internal change. Row processing,
storage and transfer are unchanged.

## Empty file schemas

2026-12-28

[Implementation](https://github.com/genome-spy/genome-spy/commit/7cf01445521b7a76008f291e037021efe1197095).
Header-only TSV accepted a retained typo on both execution paths at the master
baseline. The built-in delimited and Arrow readers now preserve field names on
an empty publication. The usual columnar path uses the header already in memory.
Vega discards the original column list in its row API. Only when a built-in
delimited row read has no rows do we ask its parser for that header again. A
missing header still defers validation. Custom readers run once. Attached fields
remain visible.

Independent review found an explicit parse directive can add a field to a
populated row. Confirmed it with a missing numeric field and included those
names for known empty headers. Simplified the row fallback and tested empty
inline CSV with and without declared columns, TSV, Arrow and an attached patient
field on both main and worker URL reads. All 139 focused tests, Core type
checking, lint, formatting and release checks passed. Net +30 production
JavaScript lines. The change requests a Core patch. No additional work per
populated row or change to column storage.

## Named and Tabix schemas

2026-12-28

[Implementation](https://github.com/genome-spy/genome-spy/commit/c07dacd7bf398227e40d6b01c46cbe0da2109d49).
The named binary and Tabix tests reproduced missing diagnostics on the #1051
branch. Preserve the file associated with decoded named blocks. Empty named row
arrays leave fields unknown, including after clearing and resetting. A headless
embed regression exercises Formula, retain, three row replacements, clearing,
resetting and a missing retained field. The independent review prompted adding a
real DuckDB zero-row Parquet file alongside the Arrow stream.

Tabix opens the file with its static TSV columns and parse options. Built-in TSV
and VCF parsers declare their fields, including attached labels. GFF3 groups and
replacement TSV parsers keep their existing behavior. The final simplification
shared how parse and descriptor fields extend known headers with URL readers.
Focused tests caught a shadowed projection variable during cleanup. Renamed it
and confirmed all 439 focused tests pass. No extra processing per row. Schema
construction occurs at open or on empty fallback reads. Core patch.

Combined all four PR heads in a local detached checkout of the #1051 stack. The
merge was clean. All 5,151 Core tests passed together with Core type checking,
dependency checks, lint and Prettier on the changed JavaScript, and release
checks. No integration commit was pushed. Net production Core JavaScript versus
master 0a448458c is +54 (+21, −7, +30, +10). Excluded eight non-comment lines in
parquet.test.fixture.js that the production counter classified as source. The
stacked branch requires a master-targeted CI run after #1051 merges.

## Phase 5 review status

2026-12-28

GitHub reported the following PRs mergeable against master at `0a448458c`.

- [#1049](https://github.com/genome-spy/genome-spy/pull/1049) passed
  [Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52252765127)
  and
  [site preview](https://github.com/genome-spy/genome-spy/actions/runs/52252765102).
- [#1050](https://github.com/genome-spy/genome-spy/pull/1050) passed
  [Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52253283910)
  and
  [site preview](https://github.com/genome-spy/genome-spy/actions/runs/52253283877).
- [#1051](https://github.com/genome-spy/genome-spy/pull/1051) passed
  [Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52253979232)
  and
  [site preview](https://github.com/genome-spy/genome-spy/actions/runs/52253979244).

[#1052](https://github.com/genome-spy/genome-spy/pull/1052) was mergeable
against #1051 at `7cf014455`. The pull request workflows do not run against
feature branches. Retarget and check the final diff after #1051 merges. Local
results are under [named and Tabix schemas](#named-and-tabix-schemas).

## Phase 5 merges

2026-12-28

Squash-merged
[#1049](https://github.com/genome-spy/genome-spy/commit/7f5b67a929d06ac42f498c706b40011b1ae59caa),
[#1050](https://github.com/genome-spy/genome-spy/commit/e4d0c79f8756c7c237cdd163d36e0b8f8f09c2d3),
[#1051](https://github.com/genome-spy/genome-spy/commit/781c6f664d6d448c6af29cab3b701270f6627bfe)
after their [checks](#phase-5-review-status). Rebased the three commits of #1052
onto master. All patches were unchanged.
[Node.js CI](https://github.com/genome-spy/genome-spy/actions/runs/52257528868)
and the
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52257528858)
passed on the rebased branch. After the
[#1052 squash merge](https://github.com/genome-spy/genome-spy/commit/20cc873f91891ff4519defa0daa3b5bac33c4419),
the master tree matched the local integration that passed all 5,151 Core tests.

Updated [#783](https://github.com/genome-spy/genome-spy/issues/783) with the
empty header workaround, named dataset contract, and criteria for comparing a
shared reader with the current ingestion paths. Stop if the prototype recreates
most of Vega Loader beside the columnar reader.

## Viewport selections

2026-12-28

[PR #1053](https://github.com/genome-spy/genome-spy/pull/1053) landed at
`cab80352e`. It retired #1051's header recovery and kept named empty row arrays
open. Its reported net reduction of 14 production lines and the single
conversion path meet the simplification criterion for #783.

Compared `d123b14b0` with that master using Node 26.8.1 and the headless worker
fixture. Use 100,000 inline points with index x, quantitative y and four extra
numeric columns. Cycle four adjacent aligned windows via zoomTo. Time through
structured cloning in both directions, reconstruction, generated IDs, collection
and host item count. Check positions, y and a retained field after timing. Every
case sent input once. Deduplicate all backing buffers in each reply including
map keys and values. JS objects, browser scheduling and painting are outside the
byte and timing claims.

Three paired trials alternating order, 32 warmups then 64 updates per case.
Ranges are per-run median milliseconds. Initial headless construction took 60–65
ms for the first case in each process and 37–51 ms on subsequent cases.

| Window                          | Bytes before → after | Master ms | Branch ms |
| ------------------------------- | -------------------- | --------- | --------- |
| 500                             | 2,000 → 2,000        | 1.25–1.33 | 1.19–1.23 |
| 1,000                           | 32,000 → 4,000       | 1.18–1.26 | 1.21–1.23 |
| 5,000                           | 160,000 → 20,000     | 1.46–1.51 | 1.40–1.47 |
| 20,000                          | 640,000 → 80,000     | 3.69–3.83 | 1.70–1.75 |
| 1,000 following even-row filter | 2,000 → 2,000        | 0.73–0.75 | 0.58–0.59 |

Plain arrays below the packing threshold also traveled previously. An earlier
short run with only ten warmups showed a 0.15 ms slowdown at 1,000. The longer
comparison puts this case within noise. Moving generated work back to the host
can change main-thread cost even when total time improves.

Independent review found a generated facet collect between two filters split the
worker input. Reproduced the placement failure, preserved the grouping and added
a regression. The same selection rule now covers chained and branched filters
with unchanged revisions. Worker readers keep table replies. Shared the transfer
list while trimming. 98 focused tests, Core types, changed JS lint and
formatting and release checks passed. Core production JS +42/−40, net +2. Core
patch improvement.

## Compact worker views

2026-12-28

[PR #1054](https://github.com/genome-spy/genome-spy/pull/1054) initially failed
a scale lifecycle test that fabricated the old selection reply. Replaced that
mock with the shared worker fixture in `65de1a937`. The 15 lifecycle tests,
[CI](https://github.com/genome-spy/genome-spy/actions/runs/52283001332) and the
site preview passed. Production code is unchanged from the benchmark.

The second branch compares `7b8170a6f` with `cab80352e`. Structured clone sends
a view's whole backing once per message. The table runner can see all changed
exports together after projection, gathering and lazy string preparation. It
checks columns and row mappings including nested values and dictionary validity.
Only the outgoing block arrays are updated. The retained graph, domain summary
keys and index keys keep their storage. No operator, reader, host protocol or
spec changes are needed. Removing the compaction call and its facet list
restores the original transport.

Copy each distinct typed view once if the buffer is at least 64 KiB, at most 64
views use it and their combined lengths cover at most half the backing. These
are transport heuristics. Overlapping but distinct views count separately.
Larger sets keep one backing, as do shared-memory buffers. A worker input,
arbitrary objects in cells or file metadata, and whole lazy string decoding are
outside this optimization.

Independent review reproduced a large slowdown from transferring thousands of
one-element views separately. Cap distinct views per buffer, stop tracking a
fragmented group, and test partial coverage. Trimming removed the extra packer
finalization API and the per-reply set of all column records.

Used Node 26.8.1 and the table processor with real structured cloning and
transfer lists. A Formula adds a changing parameter to a high unsigned x value.
Send the initial table once and change the parameter each time, with no accepted
revisions so all outputs are resent. Check computed values, cache reuse, alias
identity on shared outputs and distinct buffer bytes across the cloned reply.
Four runs per version alternating order, 16 warmups followed by 32 updates.
Ranges give per-run median milliseconds including the worker graph and clone,
excluding host rendering, worker scheduling and input transfer.

| Input and exports                                                       | Reply buffer bytes before → after | Master ms | Branch ms   |
| ----------------------------------------------------------------------- | --------------------------------- | --------- | ----------- |
| 512 Uint32 values at offset 128 in 16 MiB and a computed Float64 column | 16,781,312 → 6,144                | 1.26–1.31 | 0.014–0.019 |
| Same plus 512 Float64 values at offset 8192, raw and computed exports   | 16,781,312 → 10,240               | 0.64–0.75 | 0.022–0.030 |
| 100,000 dense rows                                                      | 2,400,000 both                    | 0.29–0.31 | 0.30–0.34   |
| Sibling uses full 16 MiB backing                                        | 16,781,312 both                   | 0.68–0.76 | 0.86–1.12   |
| 4,096 one-row blocks through Formula                                    | 49,152 both                       | 5.82–6.03 | 5.83–6.07   |
| 4,096 selection slices of a 256 KiB buffer, raw export                  | 278,528 both                      | 1.92–2.06 | 1.99–2.01   |

Initial tiny-view settlement was 4.98–5.16 ms vs 2.12–2.18 ms. The full sibling
control was slower after the smaller transfers. Rerunning that case first in
fresh processes with 48 warmups and 64 updates gave 0.67–0.82 vs 0.65–0.74 ms,
with 4.93–5.25 vs 5.11–5.36 ms initial settlement. Dense replay was 0.18–0.20 vs
0.19–0.21 ms in those runs. Allow for some overhead when nothing can be
compacted. The repeatable win is avoiding retained oversized buffers on narrow
replies.

Core production JS +103/−1, net +102. Both Phase 6 branches total +104 excluding
comments, tests and declarations. Core patch improvement. The 99 focused tests,
Core types, changed JS lint and formatting and release checks passed. The
branches merged cleanly in a detached worktree. The combined tree passed all
5,160 Core tests and Core type checking.

## Worker packing simplification

2026-12-28

[PR #1054](https://github.com/genome-spy/genome-spy/pull/1054) passed
[CI](https://github.com/genome-spy/genome-spy/actions/runs/52283001332) and
squash-merged as
[fe49e2f6c](https://github.com/genome-spy/genome-spy/commit/fe49e2f6c044e159f6885ab7a2351e04d08ab7fc).
Integrated master in
[PR #1055](https://github.com/genome-spy/genome-spy/pull/1055) before trimming.
Compared with that master, `912025253` adds 75 and removes 3 non-comment
production JS lines in Core, net +72, down from +102. The two Phase 6 changes
together add 74 lines.

The packer records references in its private outgoing descriptors while packing
each block. It decides which buffers to copy only after seeing every changed
output. This removes the runner's list of facets, the implicit mode switch based
on whether any copies exist and the second pass over every block. The cost is
shallow copies of the outgoing descriptors and tracking the reference locations.
No input cells are copied during discovery. The original thresholds and Core
patch changeset remain. Independent review confirmed that aliases in selections,
indexed sources and root lists survive cloning without detaching the original
buffer.

Repeated the [reply benchmark](#compact-worker-views) on Node 26.8.1 against
`fe49e2f6c`, with four alternating trials per version. All buffer counts matched
the earlier comparison. Per-run replay medians in milliseconds were

| Case                          | Master      | Simplified  |
| ----------------------------- | ----------- | ----------- |
| Tiny view and computed column | 1.314–1.447 | 0.014–0.015 |
| Shared exports                | 0.657–0.968 | 0.019–0.029 |
| Dense                         | 0.209–0.422 | 0.237–0.327 |
| Full sibling                  | 0.679–0.791 | 0.865–1.270 |
| Formula on 4,096 short runs   | 5.61–5.94   | 5.80–6.32   |
| Partial selections            | 1.92–1.94   | 1.68–1.78   |

First tiny settlement took 5.06–6.95 vs 2.05–2.08 ms. With the full sibling
first in fresh processes (48 warmups, 64 measurements), medians overlapped at
0.659–0.703 vs 0.661–0.701 ms. Dense replays in those trials took 0.180–0.189 vs
0.177–0.188 ms. Extra overhead remains possible for replies that cannot shrink.

Generated Arrow IPC with Flechette from 100 Uint32 fields of 10,000 rows where
field j contains i+j. Ran readArrowColumns, Project on the first and last
fields, packing and structured cloning. All 20,000 values matched. The unique
backing bytes fell from 4,008,584 to 80,000. A separate nested root list with
struct and indexed children preserved aliases and the original 1 MiB input, with
eight bytes backing its two returned positions.

Also compared the pre-trim implementation on current master (`e7855b6d2`)
directly with the simplified branch. Used createTableProcessor and structured
clone, four alternating trials with 16 warmups and 64 replays. Median ranges in
ms were 0.014–0.016 vs 0.014 for the Arrow projection, 0.026–0.031 vs
0.026–0.030 with both columns in a list of structs sharing one top-level field,
5.31–6.55 vs 5.21–6.50 for a Formula on 4,096 one-row blocks, and 0.79–1.17 vs
0.78–0.90 for all 100 fields. These are synthetic dataflow tests. The 101
focused tests, Core type check, changed JS lint and formatting, and release
checks passed.

## Phase 6 merges

2026-12-28

[PR #1055](https://github.com/genome-spy/genome-spy/pull/1055) passed
[CI](https://github.com/genome-spy/genome-spy/actions/runs/52287103354) and
[site preview](https://github.com/genome-spy/genome-spy/actions/runs/52287103379)
and squash-merged as
[eb571bee9](https://github.com/genome-spy/genome-spy/commit/eb571bee9b8c8a6aeeddc6ef62518d19dc916923).
The tree on `master` matches the tested head `912025253`. Both Phase 6 worker
changes are now on `master`. See [measurements](#worker-packing-simplification).

Rechecked two [separate findings](#separate-findings-to-track) against that
tree. With a linear domain of [70, 100] and a 600-pixel axis, the scored label
selector emitted [0, 100] alone but emitted nothing after adding [1, 10]. The
Tabix TSV parser returned the same chromosome name "1" for "01" and "1" under
automatic parsing. Both merit independent fixes. Measure the impact of overlap
checks on zooming. Before retiring the plan, recheck the remaining Phase 2
sparse cases against the per-file tabular contract and reconcile #1033 with the
merged field planning work.

## Scored label overlaps

2026-12-28

Compared `df9b7504b` against `eb571bee9`. The selector formerly searched the
ends as though they were sorted. The regression with 71 higher-scoring offscreen
rows inside a visible interval failed on master. Cache running maximum ends
alongside the existing start order for `pos2` only (eight bytes per row). Check
earlier intervals before admitting them to the final ranking. The first version
copied all visible rows when an expired interval intervened. Review identified
this cost and a wide replay took 0.347 vs 0.256 ms. Keep at most 70 winners from
the contiguous in-window starts. Prepend the overlapping earlier rows for stable
tie order. Reuse the selector and reservations across viewports. Core runtime JS
+39 / −31 non-comment lines.

Measured the operator in Node 26.8.1 on 30,000 synthetic rows with starts 100
apart, width 35, axis 1,200 px and scores i × 1,597 modulo 32,767. Used 64
linear domains starting at 700,000 + (j × 7,151 modulo 300,000), spanning 2,500
× (1 + j modulo 8) or 1.5 million for wide. Compared selected starts and
midpoints with a full overlap scan followed by the baseline selector. Repeated
the checks with three tied score levels. The fix matched all 640 comparisons.
Master differed on 19 of 64 nested domains with the original scores. These
fixtures exercise the defect and cannot estimate prevalence. Both shipped
examples use points.

Medians in ms per operator call across seven alternating batches after two
warmup batches, each with 320 replays (64 for wide) and three fresh block
arrays. Equal spans were 500. Nested spans were 5,500 every 83rd row and 50 + (i
× 29 modulo 400) otherwise. Long extends the first nested interval to 3 million.

| Workload    | Master replay | Fix replay | Master first | Fix first |
| ----------- | ------------: | ---------: | -----------: | --------: |
| Points      |         0.026 |      0.025 |         1.21 |      1.06 |
| Equal spans |         0.026 |      0.031 |         1.12 |      1.45 |
| Nested      |         0.026 |      0.029 |         1.08 |      1.30 |
| Wide nested |         0.247 |      0.251 |         1.30 |      1.52 |
| Long        |         0.026 |      0.096 |         1.03 |      1.36 |

One long interval can still force a scan back to its start. The results are
isolated operator timings and the old output differs on nested inputs. The 19
focused tests, Core type check, changed-file lint, formatting and release checks
passed. The changeset requests a patch.

## Tabix TSV reference names

2026-12-28

Compared `a9b471471` with `eb571bee9`. The first column holds the index
reference name. Numeric conversion followed by stringification collapsed "01"
into "1". Tabix now asks the delimited reader to leave this field raw, even
under an explicit numeric mapping. Other fields still use the existing inference
and parse rules. The internal argument stays separate from the public format and
the reader uses the existing null conversion. Removed the per-row
stringification pass. No benchmark was warranted for a field check once per
column that eliminates conversion and a row pass.

On master, lookup with and without a prefix and an explicit numeric mapping all
returned "1" for "01". After review the source tests check both the requested
reference and the returned name because the fixture returns every line. A parser
check distinguishes "01" and "1" in one batch. The 48 focused tests including
real indexed files, Core type check, changed-file lint, formatting and release
checks passed. The changeset requests a patch. Core runtime JS +15 / −22
non-comment lines.

## Phase 2 recheck

2026-12-28

[PR #1058](https://github.com/genome-spy/genome-spy/pull/1058) squash-merged as
[8a2c3f690](https://github.com/genome-spy/genome-spy/commit/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552).
The tested branch and master have the same tree.
[PR #1057](https://github.com/genome-spy/genome-spy/pull/1057) closed without
merging. The interval bug remains.
[PR #1033](https://github.com/genome-spy/genome-spy/pull/1033) is still open and
superseded by the composable field mapping and readers.

On that tree, 142 tests across Flatten, Fold, Collect, Formula, Window, Stack,
Identifier and AxisLabelLayout passed. These include repeated logical rows and
packed list padding. No new failure identified in those two areas.

- **Shared field binding.** Group three rows by `payload.toString` on a packed
  struct with the child array `[null, , undefined]`. Collect produced three
  groups in one selection, two when split into [0] and [1, 2] over the same
  columns, and three in the opposite block order. The first selection can
  authorize borrowing the child lane for later selections where the missing
  property should inherit from the prototype. The top-level schema is uniform.
  Limit any fix to the unsafe proof, retaining storage reuse for ordinary
  fields.
- **Axis labels.** Interleave two equal-sized files with even and odd Uint32
  values in Collect. Passing 512 rows directly to AxisLabelLayout produced
  262,144 distinct offset and visibility slots versus 1,024 on two dense blocks.
  These are slots, not heap bytes. The generated axis runs MeasureText first,
  which uses mapBlockField and compacts sparse runs. No demonstrated need to
  optimize the direct case.

Against `9f2450400`, the production line counter found +1,127 / −849 non-comment
JS lines across packages, excluding tests and declarations. Core data accounts
for +39 net in columnar, +107 in formats, +78 in workers, +5 in sources and +4
in top-level data modules. The other packages and remaining Core modules account
for +45. This is a whole-tree comparison and includes concurrent work such as
#1056. The final performance summary and decision on retiring the plan remain
open.

## Shared field readers

2026-12-28

Closed [PR #1033](https://github.com/genome-spy/genome-spy/pull/1033) without
merging. The field mapping and readers in #1034–#1036 supersede its pipeline
detector.

The [Phase 2 reproduction](#phase-2-recheck) failed on `8a2c3f690`. A shared
reader used the first selection to infer that a child named `toString` was
always present. The first fix bound readers against the entire column set.
Review exposed unnecessary sibling decoding, and a sparse selection of four rows
in a 262,144-row column with a hole at the end took 2.15 ms instead of 0.005 ms
because it scanned every slot.

In `c0038af99`, binding a packed child with a prototype name checks presence on
each requested row. A hole inherits the property and an own undefined shadows
it. Ordinary child fields use the bound cell reader. Selection-specific column
borrowing still checks the selected rows. No cache changes. The example uses an
internal packed struct, with no known built-in producer of that sparse shape.
Review checked direct and indexed structs, different selection orders and four
inherited names without decoding a lazy sibling.

Measured Collect grouping with a fresh operator in Node 26.8.1. Two processes,
five alternating warmups and eleven timed batches per version, ten runs per
batch (five for the sparse case), explicit GC before each batch. Used 32,768
rows, eight groups, checked ordered keys and group sizes against master on
equivalent inputs. Ranges of medians in ms per call follow.

| Input                                       |        Master |       Revised |
| ------------------------------------------- | ------------: | ------------: |
| One dense Uint32 block                      |         0.252 |   0.250–0.255 |
| 4,096 selections sharing one column set     |   1.050–1.072 |   0.996–1.054 |
| 4,096 separate blocks                       |   5.202–5.259 |   5.168–5.186 |
| Shared selections on a packed numeric child |   1.237–1.274 |   1.091–1.138 |
| Four selected rows with an unselected hole  | 0.0039–0.0043 | 0.0044–0.0048 |

The last comparison measures only the selected, present values. The cross-run
failure is covered separately by the regression test. The 131 focused tests,
Core types, changed JS lint, formatting and release checks passed. Core JS +15 /
−4 non-comment production lines. The changeset requests a patch.

## Final simplification and developer experience audit

2026-12-28 ·
[Reviewed tree](https://github.com/genome-spy/genome-spy/tree/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data)

Two independent reviews covered transforms and sources. The findings below are
recommendations. The only implementation in this round is the
[shared reader fix](#shared-field-readers) in
[#1059](https://github.com/genome-spy/genome-spy/pull/1059).

### Fix the failing contracts first

1. **Inline BED and VCF lose rows.** After awaiting
   [InlineSource.load](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/inlineSource.js#L54-L93),
   a valid one-line BED and a one-variant VCF each published a ready file
   containing a Promise.
   [toSourceUpdate](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/sourcePublication.js#L88-L105)
   produced a block with undefined length and no columns. Awaiting the chunk
   returned the expected single record. Inline JSON gave length one directly.
   The
   [row reader type](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/formats/builtInReader.js#L18-L23)
   returns `any`, so the type checker accepts a Promise in a row slot. Give the
   boundary a concrete rows-or-promise result, await asynchronous text in the
   source load path and surface parse failures before publishing. Exercise valid
   and invalid input, immediate dynamic updates and synchronous array and
   delimited loads. Keep the existing typed delimited block path. Do not make a
   new format list.
2. **Empty Parquet loses its schema on row reads.** With the DuckDB
   [empty fixture](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/formats/parquet.test.fixture.js#L15-L24),
   ran
   [readUrlFiles](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/urlFiles.js#L108-L136)
   and toSourceUpdate. All three cases produced zero rows. The column path kept
   `["pos"]`, but attaching `{sample: "A"}` or passing `parse: {pos: "number"}`
   left `file.fieldNames` undefined.
   [Parquet](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/formats/parquet.js#L13-L18)
   ignores the file record already passed to the row reader. Preserve the footer
   names, then let the existing reader and descriptor code extend them. Verify
   valid and misspelled retained fields with and without attached names.
   [Arrow](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/formats/arrow.js#L10-L13)
   already passes the file through.
3. **Known empty schemas stop at ordinary writers.** Ran Project(x,y) on a
   zero-row block through each operator. Used
   [bindRetainedFields](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/retainedFields.js#L76-L94)
   with the
   [binding's origin walk](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnarViewBinding.js#L1295-L1302).
   Pileup, Stack, MeasureText and TruncateText all accepted a retained `typo`.
   Bin rejected it. These were operator probes. Add a headless regression
   through the binding before changing the declarations.
   [derivedFields](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/derivedFields.js#L19-L41)
   can describe the guaranteed outputs. Include optional preference, sorting,
   grouping, value and base reads where applicable. Use unknown reads if
   completeness is unclear. Keep unknown empty named inputs valid until a schema
   arrives.

### Make the supported path easier to follow

- **Source authors.** The
  [operator guide](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/README.md#L185-L195)
  suggests assembling a resident outcome by hand. A worker returns a ticket, and
  [stageResult](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/dataSource.js#L154-L166)
  accepts it. Teach `this.complete(this.stageResult(result))` after freshness
  checks, following
  [SequenceSource](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/sequenceSource.js#L62-L80).
  Keep direct row publication for a ready array. Align the
  [URL list default](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/spec/data.d.ts#L180-L184)
  with
  [TSV](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/urlSource.js#L106-L115).
  Recheck the
  [custom-reader fallback claim](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/docs/architecture/views-and-dataflow.md#L275-L280).
  [UrlSource](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/urlSource.js#L191-L203)
  dispatches through the worker when assigned, and the worker imports built-in
  registrations.
- **Transform authors.** Show one real output declaration in the
  [running-total example](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/README.md#L93-L123).
  Keep the existing helpers. A filter preserves rows' fields, Project aliases
  can supply dictionary hints, Formula replaces fields, and RegexFold needs
  header discovery. One declaration cannot infer all four behaviors. Keep
  aliases, guaranteed names and read demand distinct. Revisit metadata placement
  only if it removes a decision for authors. Currently the
  [Inspector](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/debug/dataflowDebugSnapshot.js#L158-L164)
  and
  [dictionary hints](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/dictionaryHints.js#L24-L35)
  both look inside collector overrides for facts independent of reader lifetime.

### Deletion candidates

- The
  [Parquet row decoder](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/formats/parquetRead.js)
  is the biggest candidate at 218 physical lines. It imports internal hyparquet
  modules and generates row builders. Compare the public column decoder plus
  materialization at the row boundary with this path before removing it. Include
  wide files, multiple row groups, nulls and nested values. Check timing,
  memory, field order and attached fields. The schema fix can ship
  independently.
- [mapBlockField](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/mapBlockField.js)
  has two production callers, both deterministic text transforms. Only a test
  uses `perOccurrence`. Remove that option and its example if no real caller
  needs it. Keep
  [prepareRowOutputs](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/columnar/block.js#L125-L134)
  for occurrence-dependent writers such as Window.
- Use the existing
  [Window dispatch](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/portableOperator.js#L54-L56)
  in
  [one-shot analysis](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/runDataTransforms.js#L28-L31).
  The JoinAggregate wrapper only adds a type tag already present on authored
  specs. Migrate the parity test and ChromHMM benchmark too. The benchmark
  imports `joinAggregate.js` while Git tracks `joinaggregate.js`.
- [Legend entries](https://github.com/genome-spy/genome-spy/blob/8a2c3f690d5ad2e04b09c1f31a95c16e5023d552/packages/core/src/data/sources/lazy/legendEntriesSource.js#L112-L125)
  already exist as an array. Pass it to publishFileRows as ScaleGroups does.
  Keep incremental append support for genuine row producers.

Keep fixed source reads distinct from active collector demand. Keep worker
selection transfer tied to unchanged storage and row mappings. Field names alone
cannot establish that guarantee. There is no case here for another
transform-sequence detector, a new descriptor framework or broad block
coalescing.

## Inline reader completion

2026-12-28 · [PR #1059](https://github.com/genome-spy/genome-spy/pull/1059)
landed as
[`2c72920ed`](https://github.com/genome-spy/genome-spy/commit/2c72920edb48a8697aabd7fbaf14c5d8ee45c8f5),
the common baseline for the three independent audit fixes.

[InlineSource](https://github.com/genome-spy/genome-spy/blob/e6579d14cf8445562ea83bd0aa787339d18116e8/packages/core/src/data/sources/inlineSource.js)
now awaits a reader promise before constructing a row chunk. Row readers declare
the two possible results. Synchronous readers, delimited blocks and replacement
arrays publish immediately. The binding already awaits initial loads. Its
synchronous replay check now uses an explicit getter for inline updates. Only a
test used the former internal synchronous load method.

The collector regression read zero BED records before the fix. It now reads the
expected BED and VCF records. A malformed VCF rejects at the source line without
a ready publication. Review found no lifecycle blockers. Simplification shared
array publication and trimmed duplicate test setup. The 83 focused tests, Core,
App and Playground type checks, lint, formatting and release checks passed. New
patch changeset. Core production JS +15 / −18 non-comment lines. Only the reader
completion boundary changed. No row loop changed.

## Empty Parquet rows

2026-12-28 · The
[row decoder](https://github.com/genome-spy/genome-spy/blob/e149e105d3d7eb954914a5d43d29420912bf3762/packages/core/src/data/formats/parquetRead.js)
now retains the top-level names from the existing footer when a file contains
zero rows. The normal parse and URL descriptor code adds fields to that schema.
Review suggested returning early so an empty file skips row-group planning and
prefetch. The decoder for populated files is unchanged.

With the empty DuckDB fixture, host and worker previously accepted a typo on row
reads. Both now accept the file, parsed and attached names before rejecting the
misspelling. The same test covers the normal column path. Simplification shared
the assertions with Arrow and TSV. All 47 focused tests passed, as did Core type
checks, lint, formatting and release checks. The existing empty-file patch note
covers Parquet. Core production JS +10 / −4 non-comment lines. The larger
decoder replacement remains a separate experiment.

## Text and layout outputs

2026-12-28 · Confirmed the silent typo in a headless binding after Project on
`2c72920ed`. The
[four operators](https://github.com/genome-spy/genome-spy/commit/e5f43a57d1c856113b360db1a6621fb462e91ccf)
use the existing derived field helper. Collector projection includes the inputs
for text, preferences, grouping, sorting, values and gaps. It leaves fixed
source reads alone.

Declaring the fields fixed Project but a header-only TSV still lost the schema
at Stack. A row-based reorder emits no blocks when there are no rows. Stack now
preserves empty output blocks and gathers zero rows if gaps removed the whole
input. An unknown named schema can still be filled later.

The headless test checks inherited and generated fields before a typo. An
encoded collector over Flatten exercises optional fields and a Stack output
overwriting its input. Review added the all-gap regression. Simplification
reused the shared row fixtures. The 167 focused tests passed, with 67 rerun
after the test cleanup. Core types, lint, formatting and release checks passed.
Updated the existing derived-field patch note. Core production JS +29 / −13
non-comment lines. The populated row loops are unchanged.

## Combined audit verification

2026-12-28 · [#1061](https://github.com/genome-spy/genome-spy/pull/1061),
[#1062](https://github.com/genome-spy/genome-spy/pull/1062) and
[#1063](https://github.com/genome-spy/genome-spy/pull/1063) combined cleanly in
a detached worktree. No PR depends on another. Against `2c72920ed` the combined
change is +54 / −35 non-comment production JS lines in Core, net +19. Tests,
declarations and release notes are excluded.

The public headless API ran TruncateText, MeasureText, Pileup and Stack on
single-record inline BED and VCF data. Each returned one row with the expected
label and upper stack coordinate. A declared empty named dataset accepted a
later `datasets.set()` and cleared again. The empty DuckDB Parquet fixture,
served via a stubbed fetch with both a URL label and parse directive, completed
with zero rows. Adding a typo produced a processing error in `dataLoading`
listing `pos`, `sample` and all five generated fields.

## Retained output columns

2026-12-28 · The
[inline reader](https://github.com/genome-spy/genome-spy/pull/1061) and
[Parquet schema fix](https://github.com/genome-spy/genome-spy/pull/1062) merged
as `6cb006f44` and `220cb9067`. Keep source schemas for the Inspector, parsing
and schema-dependent transforms. Inferring an empty view's entire output solely
for `encoding.retain` required a second description of each transform and still
depended on which blocks happened to survive.

On `codex/retain-output-columns` at `1e04dc102`, check the output when rows
exist. Malformed paths and the reserved picking ID still fail immediately. A
typo in an empty fixture can now pass `genomespy check`. Use a populated fixture
for that check. Sparse rows can still omit a field. Nested checks retain member
diagnostics. Dictionary hints follow unchanged values through `inputField`.

Independent review reproduced a false match from a filtered-out file. The
regression failed on the main thread and in the worker until both validation and
suggestions skipped empty blocks. A header-only sibling cannot supply a missing
field either. Simplification removed the second expansion helper. All 5,156 Core
tests passed. Core types, changed code lint, formatting and release checks
passed. The existing unreleased minor note now covers the contract. Core
production JS +47 / −93 non-comment lines against `6cb006f44`. No new per-row
work or decoding.

## Text and layout projection

2026-12-28 · `codex/layout-field-projection` at `87a0599b9` keeps the useful
projection work from
[#1063](https://github.com/genome-spy/genome-spy/pull/1063). Leave Stack's
zero-row path alone. The declaration uses the same collector helper as other
derived fields. Merge the retention change first because the previous version of
that helper also reports field origins.

On `6cb006f44`, Flatten copied an unused column through TruncateText,
MeasureText, Pileup and Stack. With the declarations, Flatten drops the column
and the view still returns the expected lanes and cumulative counts. Review
prompted distinct roots for each read. The fixture covers the preference,
grouping, sort, base and overwritten value. Simplification reuses the shared
Stack test fixtures. All 105 focused tests passed with Core types, changed code
lint, formatting and release checks. Updated the pending expansion improvement
note. Core production JS +17 / −6 non-comment lines. No change to row kernels.
The extra setup is confined to field planning.

Both branches applied cleanly together. All 585 focused tests passed on the
combined tree. The public headless API returned the expected text and stack
coordinates for inline BED and VCF. An initially empty named dataset accepted a
row and cleared again. The empty Parquet fixture completed with a URL label and
parse directive, including when a retained name was misspelled. Combined Core
production JS net −35 lines, excluding tests and declarations.

## Retention and projection merges

2026-12-28 · Squash-merged
[#1064](https://github.com/genome-spy/genome-spy/pull/1064) as
[`725813398`](https://github.com/genome-spy/genome-spy/commit/725813398f86cb1dbcb79c3ce8c9c6ace9f9aecd)
followed by [#1065](https://github.com/genome-spy/genome-spy/pull/1065) as
[`831e1966d`](https://github.com/genome-spy/genome-spy/commit/831e1966d7ac7b0d4e9758075c9d4eaeaa2e7669).
Closed [#1063](https://github.com/genome-spy/genome-spy/pull/1063) without
merging. Both PRs passed CI. The second commit has the first as its parent. The
final tree matches the independently tested branches combined.

The authoring audit still has a few small follow-ups. SequenceSource stages
accepted worker results through `stageResult`, while the guide still constructs
a resident result by hand. The URL list specification says `txt` but the reader
defaults to TSV. Only a test uses `mapBlockField`'s per-occurrence option. The
one-shot JoinAggregate wrapper duplicates the existing Window dispatch and the
ChromHMM benchmark imports it with different casing. Legend entries can use the
existing row-array publication path. No decision on replacing the Parquet row
reader.

## Binary URL ingestion

2026-12-28 · `codex/columnar-binary-urls` at `957c637d5` against `831e1966d`. A
label on one descriptor used to force every Arrow or Parquet file in a URL
source through temporary records. The columnar graph now receives labeled
blocks. Delimited and binary readers share attachment and publication. File
labels can supply a required field. If the file contains the same name, read and
compare it even when the view drops it. Labeled files avoid range probes and
still allow decode pruning. Plain files keep existing range behavior.

1.4 accepted binary conversion mappings. The requested patch fix now rejects
them, with migration guidance. Omit `format.parse`, set it to null, change the
file type of the field, or convert values with a formula. Explicit types are
checked in the generated schema. TypeScript's open-ended `OtherDataFormat` can
still admit a mapping, so the reader checks inferred and declared types.
Regenerating the grammar index also restored its missing Fold and FilterViewport
links.

Review caught missing validation in direct worker requests and a missing
cancellation check before allocating label columns. Re-review covered
projection, field collisions and shared identity across Arrow dictionary
batches. The simplification also removed the empty binary conversion path. Core
production JS +57 / −57 non-comment lines excluding declarations and tests. All
5,164 Core tests and 60 App sample and metadata tests passed. Core types,
changed code lint and formatting, Core and App schema generation, documentation
type checks and release checks passed. Direct checks covered mixed labels, a
label-only projection, a row-only consumer, binary embed validation, and 6,000
rows projected to one of 97 file columns plus a patient label.

### Parquet decoder measurements

DuckDB 1.5.0 generated Snappy files. The tall file has 60,000 rows and four
fields (two strings, a position and a nullable score) in eight row groups. The
wide file has 6,000 rows and 97 integer fields in three groups. The nested file
has 12,000 rows of positions, lists containing nulls and structs in three
groups. Node 26.8.1 and hyparquet 1.35.0, median milliseconds of nine timed
decodes after two warm-ups. Rotated call order, forced GC before timing,
in-memory bytes, no network or rendering. Compared every row and key order,
including nested values and the attached patient label.

| Workload | Decode rows, attach, repack | Decode columns and attach | Current row reader | Public hyparquet rows | Columns and generic row materialization |
| -------- | --------------------------: | ------------------------: | -----------------: | --------------------: | --------------------------------------: |
| Tall     |                       12.40 |                      7.05 |               6.20 |                  7.39 |                                   20.77 |
| Wide     |                       17.72 |                      6.95 |               5.25 |                 14.62 |                                   32.83 |
| Nested   |                        3.87 |                      3.40 |               2.64 |                  3.22 |                                    5.10 |

The first pair isolates labeled graph ingestion without pruning. Median
increases in heap plus array-buffer bytes during these calls fell from 24.1 to
15.9 MiB, 21.1 to 14.1 MiB and 11.7 to 4.8 MiB respectively. These snapshots are
sensitive to GC and do not measure peak memory. The last three columns compare
explicit row consumers. Even a separate prototype using a cached generated row
builder after column assembly took 7.98 ms on the wide file versus 5.50 ms for
the current reader in the same run. Retain the specialized Parquet decoder for
App sample identity and metadata loads. Revisit when the public library or the
consumers change.

## Binary parse compatibility

2026-12-28 · The
[1.4 URL source](https://github.com/genome-spy/genome-spy/blob/0084576f3476be5a0300a1190b14e578066b6db5/packages/core/src/data/sources/urlSource.js#L169-L186)
accepted parse mappings. In 1.4 a mapping forced the row path, but conversion
itself was ineffective. Replayed the tagged URL source and both format modules
with the locked vega-loader 5.1.3, hyparquet 1.31.2 and Flechette 2.5.0. With
numeric values 10 and 20 in both files, a string mapping, a number mapping and
null all produced numbers. The loader checked the length of the pending promise
before the rows resolved, skipping conversion. A synchronous JSON control
returned strings.

A spec moved from TSV to Parquet could still load in 1.4 with a leftover numeric
mapping. In [#1066](https://github.com/genome-spy/genome-spy/pull/1066) the
author must remove that mapping or set it to null. The unreleased reader on
`831e1966d` does apply the conversion. A headless lookup against a string key
matched with the mapping on the pre-PR reader. Using the formula
`'' + datum.value` instead matched that key on both branches with both formats.

## Binary parse decision

2026-12-28 · The
[compatibility revision](https://github.com/genome-spy/genome-spy/commit/9dcdc67789d199fbd75b48be8a2788baa973ad46)
supersedes the proposed rejection above. Keep 1.4 specs loading. Both Arrow and
Parquet ignore parse mappings in 1.x.
[#1067](https://github.com/genome-spy/genome-spy/issues/1067) tracks removal in
v2.0.

Core and App schemas accepted explicit Arrow and Parquet types with an omitted,
null or mapped parse option. Both URL loaders kept numeric keys numeric despite
string mappings. A formula produced the requested string lookup match. Direct
checks covered the worker request, row consumers, multi-batch Arrow file
identity and in-memory input. The projection regression still dropped unrelated
columns with a legacy mapping. Re-review found no new issue. The updated branch
passed 5,160 Core tests, 60 App tests, Core type checks, schema builds, lint,
formatting and release checks. Core production JS against `831e1966d` is +47 /
−54 non-comment lines excluding tests and declarations.

## Parquet row reader decision

2026-12-28 · The
[row reader change](https://github.com/genome-spy/genome-spy/commit/664964847043eacdca9f324c87fe9980681f44cb)
supersedes the recommendation to keep the custom decoder in the
[measurements](#parquet-decoder-measurements). Sample metadata typically has at
most a few thousand rows. The public `parquetReadObjects` cost an extra 9.37 ms
on the 6,000-row, 97-column fixture. Accept that one-time cost to remove the
226-line reader and its imports from hyparquet internals. Graph ingestion still
decodes columns directly.

All 78,000 rows matched across the three fixtures. Independent review found no
regression. A direct test now checks the empty file's declared fields because
the labeled URL test exercises the column reader. The 290 focused tests, Core
type checks, lint, formatting and release checks passed. The full PR changes
Core production JS by +58 / −199 non-comment lines against `831e1966d`,
excluding tests and declarations.

## Authoring cleanups

2026-12-28 · Four independent branches start from `831e1966d`. Each received
independent review and a simplification pass. No changes to the public grammar
or runtime contracts. No release fragments needed.

- `7079e5dc8` shows `derivedFields` and worker ticket acceptance in the guide.
  Corrected URL list documentation to TSV and dropped the claim that a host-only
  reader automatically works in workers. Both guide examples ran. Verified the
  generated Core schema, local guide links and 37 source tests.
- `6386893e3` removes the test-only `perOccurrence` option. Both text transforms
  keep sparse compaction. Writers such as Window still use `prepareRowOutputs`.
  The 29 focused tests cover repeated visits and sparse selections.
- `bcf7527c0` sends tagged JoinAggregate specs straight to Window in analysis
  and benchmarks. Checked import casing and the actual ChromHMM recipe tag. All
  55 focused tests passed, including the unchanged benchmark snapshots.
- `9de0fe296` publishes the fresh legend array directly. All 106 focused tests
  passed, including domain and size updates.

Core and benchmark types and release checks passed. The changes remove 57 lines
overall, including tests and documentation. No timing runs were needed. The text
and window computations stay the same and legend publication removes a redundant
copy.

## Authoring and binary merges

2026-12-28 · Squash merges on master include
[#1066](https://github.com/genome-spy/genome-spy/pull/1066) as
[`570e81eb8`](https://github.com/genome-spy/genome-spy/commit/570e81eb89fc843f83cbf1716357702c8cc71f01),
[#1068](https://github.com/genome-spy/genome-spy/pull/1068) as
[`42c044c27`](https://github.com/genome-spy/genome-spy/commit/42c044c27bbf9239465cc7bf6d13663219115ee8),
[#1069](https://github.com/genome-spy/genome-spy/pull/1069) as
[`5f634e5e3`](https://github.com/genome-spy/genome-spy/commit/5f634e5e3fef6770b2a25615c0c04ec2ff1e1d83),
[#1070](https://github.com/genome-spy/genome-spy/pull/1070) as
[`85d78cca4`](https://github.com/genome-spy/genome-spy/commit/85d78cca48fac06580fd9d260b2751594f61df41),
[#1071](https://github.com/genome-spy/genome-spy/pull/1071) as
[`2e12d93a8`](https://github.com/genome-spy/genome-spy/commit/2e12d93a832c52fcef2f7d8452bf55924a2b398d).

## Tabix TSV publication

2026-12-28 ·
[Branch](https://github.com/genome-spy/genome-spy/commit/d581418cb1d62a5187b66ff7c1ae33e458131a6b)
against `570e81eb8`. Tabix TSV used to build records from the delimited reader's
columns and immediately repack them. This discarded typed storage. Publish each
region's columns with the file's existing identity. Combining lines before
parsing could turn a number on one chromosome into text when another chromosome
has a string in that field. VCF and GFF3 keep row chunks.

Generated indexed BGZF fixtures with bgzip and tabix. Node 26.8.1 served byte
ranges from memory using real Tabix queries, warm handles, no decompression
pool, a patient label per file, and a dictionary hint for the label column.
Measured through `toSourceUpdate` and separately through a descending Collect on
start. No network, rendering or worker transfer in the timings. Compared every
emitted record and file count. Four files use independent handles on the same
input with distinct labels. Medians in milliseconds across three runs of nine
timed batches after three warmups. Alternated order and forced GC between
batches. Sparse batches used 20 reads for 24 regions and 200 for one region.
Other batches used one read.

|   Rows | Input                        | Read and publish, base → PR | Including sort, base → PR |
| -----: | ---------------------------- | --------------------------: | ------------------------: |
| 12,000 | One region                   |                10.21 → 5.43 |              10.44 → 6.05 |
| 48,000 | Four regions                 |               35.26 → 17.35 |             35.86 → 24.42 |
| 48,000 | Four labeled files           |               34.95 → 17.49 |             41.48 → 27.77 |
|  5,000 | 68 fields across two regions |               37.90 → 13.39 |             39.31 → 14.88 |
|     72 | 24 regions                   |             0.1815 → 0.1590 |           0.1908 → 0.1994 |
|      3 | One region                   |             0.0091 → 0.0077 |           0.0105 → 0.0092 |

Sorting 24 tiny blocks added 3–9 microseconds overall in each run. Keep the
simpler design without a separate coalescing rule for small inputs. Direct
checks with matching and conflicting chromosome labels agreed with master. The
77 focused tests include real BGZF and worker reads, typed storage, mixed
inference and empty replacements. Core types, changed code lint and formatting,
and release checks passed. Independent review found no blockers. Core production
JavaScript +27 / −22 non-comment lines excluding tests and declarations.

## Tabix descriptor fields

2026-12-28 · The
[follow-up](https://github.com/genome-spy/genome-spy/commit/abbf2aef62d299abdfa527937f14430cdbb9f482)
moves label attachment into the format parsers. TSV attaches columns, VCF checks
variant fields including projected-out samples, and GFF3 labels feature records
so the labels survive Flatten. Shared region assembly only handles rows and
blocks. The full PR now adds four net production JS lines against `570e81eb8`.

Independent review found no issues. All 77 focused tests passed, as did Core
types, lint, formatting and direct checks of matching and conflicting TSV
labels. One repeat of the [benchmark](#tabix-tsv-publication) on the final
branch gave 34.52 → 17.19 ms across four regions, 34.26 → 17.30 ms across four
labeled files and 37.75 → 13.60 ms on the wide table. Reading and sorting 72
rows across 24 regions took 0.188 → 0.201 ms.

## Tabix type inference

2026-12-28 · Reproduced before and after the
[#1072 merge](https://github.com/genome-spy/genome-spy/commit/8afd80fbd52419e10e6a0fe8108e870d7469e81e).
Used a synthetic BGZF file and TBI index, the window resolver, Tabix reader,
source publication and columnar Filter in Node. The two intervals on contig `01`
were [100, 110) with ID `001` and score `12`, and [200, 210) with ID `ABC` and
score `.`.

With a window size of 100, panning from [100, 199) to [105, 204) expanded the
fetch from [100, 200) to [100, 300). The first ID changed from number `1` to
string `"001"` and its score from number `12` to string `"12"`. The filter
`datum.id === '001'` went from zero matches to one. Returning to the initial
domain reused the wider fetch. An explicit numeric mapping for start, end and
score kept one match throughout and converted `.` to `NaN`.

Tabix treats an omitted or null parse option as automatic. Eager TSV uses null
for raw fields. An empty mapping preserves raw fields in both readers. Recommend
explaining explicit mappings in the Tabix guide now. For a future default,
consider deriving just the coordinate types from the index's `columnNumbers` and
leaving other fields as text. This would change existing numeric tracks that
rely on inference. No default change decided.

## Tabix parsing guidance

2026-12-28 · [PR #1074](https://github.com/genome-spy/genome-spy/pull/1074)
shows how to preserve IDs while converting coordinates and scores. Verified the
example against the reader and inspected the generated schema. The
[v2.0 issue](https://github.com/genome-spy/genome-spy/issues/1073) leaves the
treatment of literal dots in numeric fields open. The reader still converts them
to `NaN` under explicit numeric parsing and empty fields to `null`.

## Missing numeric values

2026-12-28 · Investigated at `8afd80fbd`. Recommendation only. Preserve explicit
nulls, NaNs, absent fields and undefined through the public row and expression
APIs. A numeric operation can skip both null and NaN without discarding the
distinction at ingestion. The field type alone cannot tell whether a NaN was
missing in the source or produced by a calculation. Avoid a global conversion or
a new column kind for now.

### Behavior

Ran the delimited reader, filter and domain scan on the
[ASCAT TSV](https://data.genomespy.app/sample-data/ASCAT/raw_S96.tsv). Replaced
only null BAF entries with NaN in a temporary Float64Array. The
[example filter](../../examples/docs/examples/genomic-data/ASCAT.json#L151) kept
5,995 rows before and 10,000 after. `isValid(datum.baf)` kept 5,995 in both
cases. `datum.baf <= 0.1` kept 4,021 and 16 respectively because JavaScript
coerces null to zero. The quantitative domain stayed [0.0436, 0.9493].

Additional Node probes used the real operators with plain and typed columns.

- [Arrow](../../packages/core/src/data/formats/arrowRead.js) and the collector
  round-tripped `[1.5, null, NaN, 0]`. Combining null and NaN merged distinct
  Aggregate groups and caused a duplicate self-Lookup key. Keep raw values in
  group keys, sorting, lookup, expression inputs and published data.
- On `[2, missing, 4]`, Aggregate valid, sum, mean, median, min and max and
  Window mean agreed.
  [Window](../../packages/core/src/data/columnar/kernels/windowOps.js)
  prev_value and next_value returned 2 and 4 for null, but NaN twice for NaN.
  This matches the documented non-null contract. Review separately.
- [Stack](../../packages/core/src/data/columnar/transforms/stack.js) zero
  produced upper bounds `[2, 2, 6]` for null and `[2, NaN, NaN]` for NaN.
  Normalize also lost the final segment. Diverging handled both correctly.
- A [brush](../../packages/core/src/selection/selection.js) spanning [0, 2]
  accepted a null coordinate as zero.
  [Linearization](../../packages/core/src/data/columnar/transforms/linearizeGenomicCoordinate.js)
  mapped null to the chromosome offset and NaN to NaN. Check numeric validity at
  those boundaries and preserve integer storage for complete inputs.
- Code inspection found that the App's
  [Remove missing values](../../packages/app/src/sampleView/state/sampleOperations.js#L271)
  leaves NaNs in place. Unformatted text can display NaN where null produced an
  empty label. No browser or rendered output tests in this audit.

### Transport experiment

Measured all five ASCAT columns in Node 26.8.1 using
[the worker packer](../../packages/core/src/data/worker/packTable.js) and
structuredClone, including reconstruction. No browser, thread scheduling,
parsing or drawing in timings. Six warmups and 18 rotating trials per option
with GC before each. Median milliseconds.

|    Rows | Existing | Temporary lossless bitmap | Prebuilt NaN column |
| ------: | -------: | ------------------------: | ------------------: |
|  10,000 |     1.11 |                      0.88 |                0.66 |
| 250,000 |    17.16 |                      7.07 |                4.89 |

Repeated the source lines 25 times for the larger table. A second large run gave
17.01, 7.02 and 4.74 ms. The prototype packed just BAF into a fresh Float64Array
and one bit per row, transferred both and reconstructed the ordinary array.
Checked full column equality. The NaN case excludes conversion and changes
values. The prototype omits general dispatch and shared buffer handling. On the
repeated BAF column alone, a prebuilt NaN column sped up Aggregate sum (3.27 to
2.17 ms), but mean went from 2.75 to 3.05 ms. Single-column clone timings varied
substantially between harnesses. Profile real browser traffic before considering
any transport change. No prototype code added to the repository.

## Handling missing measurements

2026-12-28 · Six independent PRs based on `8afd80fbd`, each reviewed by Sol and
simplified. Preserve Arrow nulls, numeric NaN and field absence on input. No
changes to parser inference, storage formats or worker transport.

- [#1077](https://github.com/genome-spy/genome-spy/pull/1077) gives missing or
  non-finite measurements NaN stack endpoints without changing the next segment.
  Preserved the existing information layout's one gap per aggregated gap row.
  Whether the gap should carry the full aggregate weight is a separate question.
  Covered all layouts and the sequence logo case.
- [#1080](https://github.com/genome-spy/genome-spy/pull/1080) initially filtered
  geometry so missing positions stayed searchable. The early SVG, GPU packing
  and search checks and rendering timings below describe that prototype. The
  [merged revision](#final-linearization-decision) removed the rendering filter
  and changed which records remain searchable.
- [#1079](https://github.com/genome-spy/genome-spy/pull/1079) checks interval
  endpoints before comparisons and extends the typed numeric fast path to
  ranges. Tested filtering and host predicates.
- [#1075](https://github.com/genome-spy/genome-spy/pull/1075) removes numeric
  NaN along with null and undefined. Keeps zero and the string "NaN". Refreshed
  the generated action catalog.
- [#1078](https://github.com/genome-spy/genome-spy/pull/1078) uses `isValid` in
  ASCAT, BAM and BEDPE examples. Checked 13 expressions with missing values,
  zero and a positive value. Ran BEDPE offline. No live downloads or browser
  checks for the remote examples.
- [#1076](https://github.com/genome-spy/genome-spy/pull/1076) describes the
  missing value contract in the developer guide, including when numeric
  conversion loses information.

### Local timing checks

Node 26.8.1. Median milliseconds per run on valid inputs, baseline then PR.
Alternated implementations and compared outputs. These are CPU measurements and
exclude drawing.

| Operation                                | Baseline |    PR |
| ---------------------------------------- | -------: | ----: |
| Stack zero                               |     3.15 |  3.16 |
| Stack normalize                          |     3.77 |  3.75 |
| Stack diverging                          |     3.35 |  3.41 |
| Stack information                        |     4.83 |  4.45 |
| Brush typed point                        |     0.35 |  0.37 |
| Brush typed range                        |     0.84 |  0.46 |
| Brush ordinary point                     |     0.76 |  0.88 |
| Brush ordinary range                     |     0.85 |  0.99 |
| Linearize uint32                         |    0.302 | 0.350 |
| Linearize selected uint32                |    0.211 | 0.228 |
| Linearize ordinary                       |    2.244 | 2.375 |
| Linearize with per-row chromosome lookup |    3.573 | 3.775 |

Stack used 60,000 positive measurements in groups of 16. Brush and linearization
used 250,000 rows. The selected linearization visited half of them. Checking
presence costs most on ordinary brush arrays. Preparing a fresh rendering input
with one position field took 0.001 ms for uint32, 0.41 ms for Float64, 1.75 ms
for an ordinary array and 2.01 ms with every tenth position null. Only missing
positions require a new selection. The result is reused across draws for a
publication and its encoders.

## Domain reads and position validity

2026-12-28 · Both branches start at `8afd80fbd`. Sol reviewed each. The readout
now uses the viewport scan with no constraints for nested paths and expressions.
Only accessors that need records materialize them. Keep direct field summaries.
The position change uses the same coordinate conversion helper as
[#1080](https://github.com/genome-spy/genome-spy/pull/1080). A merge preview
with each of the other branches was clean. Keep the existing worker fallback for
raw quantitative fields because re-extending NaN extrema erases them.

Compared complete outputs for valid inputs on Node 26.8.1. Median milliseconds
per scan, alternating baseline and branch, forcing GC before each timed batch.

- `e015c8586` · 30,000 rows with one nested score and eleven other columns. Six
  warmups and 16 trials. Full nested scan 17.63 → 1.51, equivalent expression
  17.35 → 16.26, unchanged constrained scan 1.61 → 1.67. Checked selected rows
  in a packed struct with a lazy sibling. 121 tests passed.
- `4683364f4` · 250,000 valid positions. Ten warmups, 20 trials of 14 scans. A
  separate position subclass slowed the typed scan from 0.85 to 1.12. Keeping
  finite numbers on the common path gave 0.86 → 0.85 for uint32, 1.93 → 1.90 for
  ordinary arrays and 3.53 → 3.26 for the viewport scan. Checked missing values,
  numeric strings, reversed intervals and summaries. 185 tests passed. Both
  branches passed Core types and release checks.

## Native source publication

2026-12-28 · `a0ae53ea3` against `8afd80fbd`. The eager sample identity loader
was the sole production caller of the internal `acceptColumns: false` option.
Removed that option and the receiver flag in URL and BAM readers. The eager
`readDataSourceRows` consumer materializes blocks and accepts existing row
chunks. The App's separate metadata adapter still uses the row reader. Sol
identified two entry points in 1.4. Keep `acceptColumnBlock` installed for
connected custom sources and implement `createBamReadDatum` through the same BAM
packer. Deep imports connecting a receiver directly must now handle both
publication shapes. Runtime JS decreased by 36 lines and the branch removed 135
lines overall.

- Verified Arrow replacement dictionaries and labeled Parquet records in file
  order. The 399 focused tests, Core and App type checks, lint, formatting and
  release checks passed. The combined Core snapshot with the two domain fixes
  and #1080 passed 684 tests after including the Tabix and 2bit fixtures.
- Node 26.8.1. Used in-memory responses for 3,000 sample identities with patient
  and value. Compared complete records through `readDataSourceRows` with
  identical results. Six warmups and 16 alternating trials of six loads, GC
  before each batch. Median milliseconds for Arrow 0.60 → 0.96, Parquet 0.59 →
  1.00, TSV 0.98 → 0.98. Replacing array flattening with nested loops did not
  help. Accept the cost of generic record conversion for small identity tables.
  Normal visualization data remains in columns throughout publication.

## Domain and source integration

2026-12-28 · Confirmed
[#1075](https://github.com/genome-spy/genome-spy/pull/1075) at `ee6e50c94`,
[#1076](https://github.com/genome-spy/genome-spy/pull/1076) at `f7372f48d` and
[#1077](https://github.com/genome-spy/genome-spy/pull/1077) at `591c96663` on
master.

[Domain results](#domain-reads-and-position-validity) cover
[#1081](https://github.com/genome-spy/genome-spy/pull/1081) and
[#1082](https://github.com/genome-spy/genome-spy/pull/1082).
[Source results](#native-source-publication) cover
[#1083](https://github.com/genome-spy/genome-spy/pull/1083).
[#1080](https://github.com/genome-spy/genome-spy/pull/1080) CI caught an
unclassified import. `b118fd1b0` includes the shared coordinate utility in the
same dependency rules as the other host-independent utilities. Verified the
dependency checks on that branch and the combined source snapshot.

## Final merges

2026-12-28 · Confirmed on `master` after the
[domain and source integration](#domain-and-source-integration).
[Tabix guidance #1074](https://github.com/genome-spy/genome-spy/pull/1074) was
still open at review time.

| PR                                                          | Squash commit                                                                                           | Outcome                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| [#1084](https://github.com/genome-spy/genome-spy/pull/1084) | [`504a92fdb`](https://github.com/genome-spy/genome-spy/commit/504a92fdb77982361df4b2c8258bc4d2ab8e80bc) | Lookup dictionary keys                       |
| [#1085](https://github.com/genome-spy/genome-spy/pull/1085) | [`eceb70450`](https://github.com/genome-spy/genome-spy/commit/eceb704506c335c013e1de2f868d3b9a266572b2) | Multi-chromosome linearization               |
| [#1083](https://github.com/genome-spy/genome-spy/pull/1083) | [`2e5dbd150`](https://github.com/genome-spy/genome-spy/commit/2e5dbd1508bb80f11bcb698a2208bdabc51a682e) | Native source publication                    |
| [#1082](https://github.com/genome-spy/genome-spy/pull/1082) | [`74e32207c`](https://github.com/genome-spy/genome-spy/commit/74e32207caa1c9439ac76d32c2f6b1b89a89eeac) | Domain validity                              |
| [#1078](https://github.com/genome-spy/genome-spy/pull/1078) | [`6332f9e59`](https://github.com/genome-spy/genome-spy/commit/6332f9e59e77be41c020fee9678e138d3176cf29) | Genomic examples                             |
| [#1081](https://github.com/genome-spy/genome-spy/pull/1081) | [`7f4c958b2`](https://github.com/genome-spy/genome-spy/commit/7f4c958b2299b90561ed3a316d47b6b347947d10) | Nested domain scans                          |
| [#1079](https://github.com/genome-spy/genome-spy/pull/1079) | [`3e80baba9`](https://github.com/genome-spy/genome-spy/commit/3e80baba9225ccc226ebde10a8748bd475695908) | Interval selection filters                   |
| [#1086](https://github.com/genome-spy/genome-spy/pull/1086) | [`60cbaf4ec`](https://github.com/genome-spy/genome-spy/commit/60cbaf4ec265b22f2d41f0971a0349bb79e01e0a) | Shared dictionary matches and FilterViewport |
| [#1080](https://github.com/genome-spy/genome-spy/pull/1080) | [`23440be6d`](https://github.com/genome-spy/genome-spy/commit/23440be6d6fcdf2d8cf1170d3ef736ba91518e23) | Filter missing genomic positions             |

### Final linearization decision

[#1080](https://github.com/genome-spy/genome-spy/pull/1080) went through a
rendering filter and then a fail-fast prototype. The merged operator drops a row
when any requested position is missing, empty or non-finite. Only affected
blocks need a mask and another pass. A rendering filter and cache are
unnecessary. An interval needs both ends. Sibling layers that use different
fields can retain different rows. Implicit linearization runs after the view's
transforms. Explicit linearization affects subsequent counts. Search uses the
surviving rows. Direct index and prelinearized locus fields still require valid
input. Unknown contigs still fail. Keep stricter validation for
[#767](https://github.com/genome-spy/genome-spy/issues/767).

Compared with `60cbaf4ec` on Node 26.8.1, medians for 250,000 valid positions
were 0.33 → 0.22 ms for dense uint32, 1.46 → 1.50 ms for two dictionary
chromosomes, 2.07 → 2.22 ms for plain strings and 2.17 → 2.60 ms for fractional
positions on two dictionary chromosomes. Outputs matched. The fractional
slowdown was already present in the fail-fast revision. A dense Float64 column
with integer values took 0.48 ms with all values present, 0.69 ms with one
missing and 0.73 ms with 1% missing. Verified 4,864 Core tests, worker
filtering, sibling search and 26 headless example checks. The Sashimi check
omitted the lazy BigWig track.

### Dictionary results

The three dictionary PRs above measured operator execution on Node 26.8.1
against their respective bases and checked equal outputs. These timings exclude
ingestion and rendering.

- #1084 · One million rows repeated from the GWAS example, six labels, reused
  foreign index and 25 warm trials. Existing dictionary 12.03 → 7.11 ms. Plain
  strings 9.87 → 9.51 ms. Encoding solely for Lookup cost more than it saved.
- #1085 · 250,000 positions on 22 hg38 chromosomes, 25 trials. Sorted 3.33 →
  1.65 ms, shuffled 6.22 → 3.06 ms. Plain and validity controls took 1–5%
  longer.
- #1086 · A 3,000-base window moved through 12 locations on 250,000 intervals.
  Across 27 timed calls, 22 sorted chromosomes took 2.60 → 1.42 ms and shuffled
  took 5.72 → 2.92 ms. The shared helper keeps each operator's treatment of
  misses.

The final review tried nominating the chromosome column in FilterViewport on
100,000 alternating TSV labels. A window update needed two offset map lookups
instead of 100,000. Publication plus first settlement cost about 0.4 ms more.
Each subsequent update saved only 0.04–0.05 ms across two runs of 25 trials with
ten updates per trial. Selected rows agreed. Keep nomination optional.

## Final review

2026-12-28 · Reviewed the merged tree at `23440be6d` against `9f2450400`.
Independent reviews covered architecture, authoring, sources and performance.
Keep the graph, block representation and separate planning lifetimes. The
findings below are follow-ups. Unless indicated otherwise, the correctness and
sparse Project cases also reproduced at the plan baseline.

### Correctness findings

- **[Point selection #924](https://github.com/genome-spy/genome-spy/issues/924).**
  Select record 3 of 1–4 with `encoding.key`, then filter out 1. The API still
  reports 3 while the color encoder highlights 4. Automatic IDs follow encounter
  order. An explicit Identifier before the filter prevented this particular
  failure. Reconcile selection membership and IDs on publication. App
  restoration [#881](https://github.com/genome-spy/genome-spy/issues/881) has a
  separate trigger.
- **Positional brushes.** With bounds [5, 10], `fields.x = "region.start"`
  matched a literal dotted 7 instead of the nested 3. Escaping the dot failed.
  Parse paths consistently in `selection/selection.js` and the typed filter. Use
  the direct shortcut only for a resolved single root.
- **Moving Window.** Frame [-1, 0] over `[1, "NA", 3, 4, 5]` left sum NaN after
  the token departed. Minimum threw an internal state error. Infinity also
  poisoned later sums. Test eviction against fresh frames and preserve
  established whole-frame semantics in `windowAggregateOps.js`.
- **Coverage.** With [0,6), [2,null), [4,5), the sweep emitted spans ending and
  starting at null. A NaN end produced depth 3 on [4,5). Validate raw endpoints
  and weights before advancing the sweep.
- **Displace1D.** With positions null and 1 and length 10, both labels moved by
  4.5 in opposite directions. `facetColumns.js` multiplied null into zero before
  solver validation. Check raw inputs before conversion.
- **Projection replay.** Flatten `items`, project it and sample one row. Show a
  sibling requesting `extra` from the same expansion. With controlled randomness
  the sample changed from 1 to 4. A sibling requesting only `items` left it
  alone. Both named and encoded policies can rerun volatile work since
  [#926](https://github.com/genome-spy/genome-spy/pull/926). The earlier
  late-attachment probe did not cover this intervening Project. Preserve results
  when only physical width changes, including random formulas and filters. Keep
  genuine data and parameter updates observable.

### Storage and transfer

- **Nested Project.** Sort two files with alternating keys. Project `meta.score`
  from ordinary objects. At 200 and 2,000 total rows, `requireColumn` allocated
  20,000 and 2,000,000 distinct array slots. A direct column reused 200 and
  2,000 slots. These counts measure array lengths. Compact sparse runs when
  materialization is necessary and preserve borrowing otherwise. No new block
  layout is needed for
  [#777](https://github.com/genome-spy/genome-spy/issues/777).
- **Labeled Arrow regression after
  [#1066](https://github.com/genome-spy/genome-spy/pull/1066).** A worker-owned
  URL with a sample label and `datum.x === 42` returned one correct row. Both
  UTF-8 and dictionary IPC inputs carried 100,000 strings (`feature-0` through
  `feature-99999`) in the cloned reply, totaling 1,288,890 UTF-8 bytes. At
  `42c044c27` the labeled row path returned one 10-byte string. Excluding the
  name returned none. These are string contents only. The in-process reader and
  table processors exposed shared backings during worker preparation, even after
  an intermediate formula compacted the block. Keep native ingestion.
  Investigate sparse string compaction before cloning, checking shared
  full-width siblings and replay separately.

### Source contracts

- **BigBed.** With real BED parsing and synthetic features, two AutoSQL layouts
  containing `score_A=10` and `score_B=20` shared one window block. RegexFold on
  `^score_(.+)$` produced A/10 and A/undefined. Separate blocks produced A/10
  and B/20. Keep descriptor identity across regions in the source and preserve
  region-major order. Test local and worker publication.
- **JSON.** A 200 response containing only `[` with `onLoadError: "skip"`
  yielded an empty result as plain JSON and a parse failure as gzip. Move
  parsing outside the download-skip boundary for both encodings.

### Authoring exercises

A temporary −log₁₀(p) operator used `derivedFields` and `mapBlockField`. A
first-row-per-sample filter used `passThrough`, `finishFilter` and
`preserveOrdering`. Repeated selections, reversed dictionary vocabularies, two
files and two facets worked without graph or worker protocol changes.
Distinguish drop-only filtering from reordering in the guide. Field preservation
alone does not establish that a worker can send just physical row indices.

The multibatch Arrow window example works locally. A wrapped worker ticket can
be staged as a malformed block by the default publisher. Follow Tabix's
`stageResult` override until the base publisher accepts both shapes. For a new
whole-file binary decoder, the current interfaces split format options,
multibatch output and header projection. Consider adapting a single block
decoder for row consumers when a concrete format requires it. Keep range
requests separate from decode pruning.

### Cumulative results

From `9f2450400` through `23440be6d` (53 commits including concurrent work), the
production counter measured +1,274 / −1,184, net +90 across 94 changed JS files
under `packages/core/src/data`. Tests, declarations, blank lines and
comment-only lines excluded. Transforms +70, other columnar modules +21, workers
+78, sources −26, formats −26 and top-level data modules −27. Including
declarations gives net +97. Starting before the first guide at `31d5272ef` gives
+2,829 / −2,569, net +260 runtime JS lines including the earlier rounds. The two
ranges overlap.

Ran `packages/dataflow-bench/src/isolatedBenchmark.js` with `--arm column`,
`--scale 3`, `--repeats 25`, generated expressions and each input mode. The
pinned row checkout `d9c18e8fa` provided the equality oracle. `c181fd324` and
the squash merge have identical trees. Median of five process medians in
milliseconds, alternating revision order with three warmups per process on Apple
M5, Node 26.8.1. All parity checks passed.

| Workload                                                | Rows, baseline → merged | Typed, baseline → merged |
| ------------------------------------------------------- | ----------------------: | -----------------------: |
| Signals, 54,000 rows                                    |           1.825 → 1.880 |            1.970 → 2.005 |
| Signal replay                                           |           1.605 → 1.551 |            1.704 → 1.746 |
| Grouped categorical coverage, 54 samples × 180 segments |           3.673 → 2.825 |            3.679 → 3.011 |
| Regrouping                                              |           2.501 → 2.432 |            2.498 → 2.463 |
| Window replacement                                      |           2.328 → 2.340 |            2.404 → 2.360 |
| Nested expansion, 4,200 parents                         |           0.277 → 0.277 |            0.233 → 0.234 |

Execution of grouped categorical coverage improved 18–23% on this fixture with
some run-to-run variation. Other differences were within about 3%. The focused
suite passed 1,203 tests across 117 files. The review used synthetic inputs,
headless Core and in-process workers. The original patient cohort was
unavailable. The isolated timings exclude drawing, network I/O and worker
transfer. No full interactive browser or GPU pass was repeated.

## Six review follow-ups

2026-12-28. Six independent branches start at
[`23440be6d`](https://github.com/genome-spy/genome-spy/commit/23440be6d6fcdf2d8cf1170d3ef736ba91518e23).
Each has an implementation commit, independent Sol review, a review revision and
a simplification commit. Each includes a Core patch changeset. The pending
release remains minor. Core TypeScript, changed JavaScript lint, dependency
checks, changeset validation, release status and whitespace checks passed in
each worktree.

| Change                       | Focused tests | Production JS added / removed | Net |
| ---------------------------- | ------------: | ----------------------------: | --: |
| Positional brush field paths |            57 |                         9 / 7 |  +2 |
| Moving Window recovery       |            53 |                       62 / 37 | +25 |
| Coverage input validation    |            19 |                         6 / 0 |  +6 |
| Displace1D missing values    |            70 |                       16 / 10 |  +6 |
| Nested Project storage       |           529 |                       43 / 24 | +19 |
| Sparse worker labels         |           107 |                       77 / 14 | +63 |

The suites overlap. The production counts cover Core source JavaScript excluding
tests, declarations, blank lines and comment-only lines.

### Decisions after review

- Positional intervals use the gradient filter's field path syntax. A literal
  dot needs escaping. Keep the typed loop for simple field names and accept
  omitted secondary endpoints. The change is in filter construction, so no scan
  benchmark was needed.
- Window counts non-finite contributions separately for sliding frames. Keep
  present nonnumeric strings distinct from raw missing values. Preserve the
  online mean's dependence on input order. A temporary comparison of 1,000 input
  triples followed by three finite values checked nine aggregates over six
  moving frames against fresh evaluations. All 54,000 comparisons passed with
  absolute tolerance 1e-10 for rounding. Finite arithmetic overflow remains
  outside this fix.
- Coverage rejects non-finite coordinates and weights and intervals with
  `start >= end` before updating the sweep. Finite negative weights remain
  valid.
- Displace1D converts missing inputs to NaN before scaling so the solver can
  reject them. Applying that conversion to every facet reader broke null widths
  in legend layout. A converter per operation preserved the legend's default and
  avoided the cost of separate position and length callbacks. Checked numeric
  strings and null legend widths directly.
- Project budgets only the requested outputs and keeps the original block for
  diagnostics. Borrow complete columns, including packed children. In mixed
  compact output, gather the borrowed columns into the new row order. The
  initial approach gathered unused input fields and underestimated the cost of
  several materialized outputs. A 64-column test with two nested outputs fell
  from 16,384 slots in that revision to 256.
- Worker replies decide once per shared backing. When the backing has at least
  512 entries and the exported columns together have fewer than a quarter as
  many rows, remap their source indices. Returning flat strings could repeat a
  long sequence per row. With one 1 MiB dictionary entry selected 100 times, the
  final serialized result was 1,048,830 bytes, down from 1,117,378 on master.
  Dense siblings keep sharing. Common gather behavior stays unchanged. A
  sparsely referenced list or indexed parent may still retain full child storage
  when its leaf has no sparse mapping.

### Follow-up measurements

Synthetic inputs on Node 26.8.1. Each process alternated the base and candidate
after 24 warmups per version. Times are medians of three process medians in
milliseconds, with 51 samples per process or 31 for worker packing and
structured cloning. The worker timings use already decoded labels. These
microbenchmarks exclude I/O, browser scheduling and rendering.

| Workload                                       | Master | Candidate |
| ---------------------------------------------- | -----: | --------: |
| Window sum, 16-row frame                       |  2.215 |     2.307 |
| Window sum, whole partition                    |  1.401 |     1.417 |
| Window mean, variance and sum, 16-row frame    |  4.152 |     4.243 |
| Window mean, variance and sum, whole partition |  1.937 |     2.201 |
| Weighted Coverage                              |  2.001 |     1.992 |
| Displace1D, constant length                    |  1.038 |     1.066 |
| Displace1D, length field                       |  1.281 |     1.301 |
| Project, direct                                |  0.147 |     0.084 |
| Project, nested object                         |  1.068 |     0.383 |
| Project, packed child                          |  0.173 |     0.104 |
| Dictionary reply, one row                      |  1.735 |     0.007 |
| Dictionary reply, all rows                     |  1.762 |     1.766 |
| Lazy string reply, one row                     |  1.733 |     0.007 |
| Lazy string reply, all rows                    |  1.745 |     1.744 |

The numeric and worker cases use 100,000 rows. Paired medians showed a 2–3% cost
for Displace1D and up to 4% for sliding sum. Whole-partition moments were noisy,
with paired ratios of 0.97, 0.99 and 1.19. Project uses two files of 1,000 rows
sorted into alternating runs. Distinct output array lengths for the nested field
fell from 2,000,000 slots to 2,000. Both borrowing controls stayed at 2,000
slots.

Separately, reran the [labeled Arrow IPC reproduction](#storage-and-transfer)
with the URL reader, filter, worker and structured clone. Both UTF-8 and
dictionary inputs sent only `feature-42` (10 UTF-8 bytes), previously 100,000
labels (1,288,890 bytes). The UTF-8 decoder read one entry. Projecting the name
away caused zero reads. Row values matched in each case.

Opened six mergeable PRs against the reviewed master revision. See
[the PR list](columnar-consistency-plan.md#review-follow-ups). All six link to
the
[measurement snapshot](https://github.com/genome-spy/genome-spy/blob/a703b5ab5b7143b8c4657ae8b769d267adc5a744/plans/columnar-consistency/journal.md#six-review-follow-ups).

## Source and restoration follow-ups

2026-12-29. Confirmed squash merges of #1091–#1096 and the Tabix documentation
in #1074. Four branches target `7a48fdec4`. BigBed builds on the lazy
publication branch at `ace693b96`. Each has an implementation commit, Sol
review, a review revision and a simplification commit.

| Change                    |          Focused tests | Production JS added / removed | Net |
| ------------------------- | ---------------------: | ----------------------------: | --: |
| BigBed file schemas       |                     30 |                       49 / 69 | −20 |
| JSON parsing              |                     82 |                        6 / 12 |  −6 |
| Lazy publication          |                     48 |                       13 / 12 |  +1 |
| Filter author guide       | Format and diff checks |                         0 / 0 |   0 |
| App selection restoration |                     34 |                       39 / 41 |  −2 |

Production counts compare each branch with its own base and exclude tests,
declarations, blank lines and comment-only lines. Runtime branches passed
package type checks, changed JS lint, dependency and release checks. BigBed,
JSON and App have patch fragments. Existing release status remains minor.

- The base publisher accepts intact file results or worker tickets. Tabix now
  shares it. A bare single block still receives the source's file label.
- BigBed keeps descriptor identity across regions in request order. Each run has
  one parser, eliminating cross-file layout keys and mixed-schema writes. The
  local and worker test now folds different fields in two regions.
- JSON uses text transport and one parser. A malformed response fails during
  parsing even when a missing URL would be skipped.
- The guide separates filtering from reordering and explains the physical
  requirements for selection-only worker replies.
- For [#881](https://github.com/genome-spy/genome-spy/issues/881), flush
  synchronous filter changes before resolving record keys. Keep the existing
  pending-publication subscription. Sol confirmed that a debounced replay can
  still expose the previous table as ready, and a record selection filtering
  another record selection has a dependency within the second pass. These need
  distinct readiness and dependency investigations. Avoid polling or replaying
  the entire state until it stabilizes. Neither case is addressed by this PR.

### Parsing measurements

Local Node 26.8.1, synthetic inputs with output parity checked against the
unchanged parser code at the base. BigBed used 40,000 features, two processes,
20 warmups and 51 alternating measurements per version. Median milliseconds in
the two processes were 0.804 → 0.813 and 0.804 → 0.801 for mixed scalar fields,
0.676 → 0.679 and 0.683 → 0.663 for numeric fields, 3.014 → 1.678 and 3.042 →
1.783 for a row-parser stub, and 0.830 → 0.794 and 0.832 → 0.801 for eight
compatible files. The stub measures packing, excluding BED parsing. Two plain
JSON responses with 20,000 rows each took 2.23 → 2.22 ms, median of 21
alternating measurements after six warmups. No network or drawing time was
included.

[All five PRs](columnar-consistency-plan.md#source-and-restoration-follow-ups)
opened without conflicts. BigBed #1099 targets #1098, so the repository's
master-only PR workflows do not run on that branch yet. The combined local
lazy source, worker and RegexFold suites passed 317 tests. After squashing
#1098, rebase #1099 onto master and confirm CI before merging it.

## Archive

All five [source and restoration PRs](columnar-consistency-plan.md#source-and-restoration-follow-ups)
merged. [#1104](https://github.com/genome-spy/genome-spy/pull/1104) keeps
debounced updates pending while the previous rows remain visible.
[#1105](https://github.com/genome-spy/genome-spy/pull/1105) retries only
record selections waiting for data. Restoring a record selection that depends
on another record selection remains a limitation.

[#1103](https://github.com/genome-spy/genome-spy/issues/1103) tracks replay
that can rerun sampling or random expressions.
[#924](https://github.com/genome-spy/genome-spy/issues/924) tracks selection
identity after record IDs regenerate. We closed the
[selection-clearing prototype](https://github.com/genome-spy/genome-spy/pull/1106)
without merging it. Its complexity outweighed the demonstrated benefit.
Revisit key-based matching when a concrete use case emerges.

The [summary](summary.md) links the main decisions and measurements.
