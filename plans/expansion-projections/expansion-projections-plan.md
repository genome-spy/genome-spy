# Extend expansion projection after #925

For [#815](https://github.com/genome-spy/genome-spy/issues/815), use the same
backward pass as CIGAR summaries. Keep one reviewable branch if the changes
stay local to operators and share field selection and tests. Split a change
that needs different planner semantics or a wider public contract.

[Graph](../../packages/core/src/data/columnar/graph.js) already owns monotonically
widening demand and replay. Operators own their reads, shape and physical output.
Keep full output for public rows, unknown consumers and opaque reads. Preserve
explicit restrictions, diagnostics, field order, empty blocks, file provenance
and side effects of validation. Prefer optimizing actual gathers over adding
schema flags, changing sources, moving projections into examples or changing
bindings. Deleting these operator rules must only restore full computation.
Use existing main/worker binding and graph tests and compare final rows with
unpruned runs. No schema or migration work. Add a Core performance changeset.

- [x] **Nested lists**. In field-based `flatten`, gather only required parents.
  Trace all source paths plus inherited demand through consecutive expansions.
  Exclude aliases and index from inheritance, keep computing every expansion,
  preserve padding and root-list behavior. Verify both GFF3 annotation
  pipelines, sibling demand and late readers. Measure rows and time.
  Commit — `perf(core): skip unused parent fields in flatten`.
- [x] **Mismatches**. Reuse the CIGAR field gatherer for `alignmentMismatches`.
  Preserve optional inherited baseQuality when a generated score is missing.
  Keep explicit lists and test collisions and sparse inputs. Remove only the two
  summary hints. Compare against full and manual versions on BAM data.
  Commit — `perf(core): infer inherited mismatch fields`.
- [x] **Folds**. Discover the complete per-file layout before omitting retained
  columns or unneeded value arrays. Preserve all patterns, missing combinations,
  sample order, dictionaries, label collisions and skipRegex. Keep the key
  available. Trace strict regexExtract reads through the GISTIC project,
  keeping conditional overwrites conservative. Verify unmatched patterns,
  late readers, multiple measures and actual GISTIC output. Measure both wide
  and small folds before judging usefulness.
  Commit — `perf(core): skip unused columns after regexFold layout discovery`.
- [x] Compare main/worker outputs, verify examples, run focused and integration
  checks, inspect the combined cost and decide the PR split. Retire this plan
  after recording results.

Plan review confirmed the existing planner suffices. Subtract generated names
before adding list roots, use block keys for sparse parents and permit absent
baseQuality in mismatch shapes. Keep fold discovery wide and retain original
measure indices. Verify samples unique to an omitted measure and key collisions.

## Outcome

One PR with three implementation commits. All three use the same helper to
preserve diagnostic field names. The graph, worker protocol and public grammar
require no behavior changes. Core gained 60 production lines (+86/−26 against
`c29305a1c`, excluding tests, comments and declarations).

### Local measurements

Each cell gives a median in milliseconds over 21 measured runs per mode,
rotating order after five warmups. Each run builds and settles a fresh graph
on prepacked inputs, including projection planning when enabled. The baseline
runs the same code with planning disabled. Final rows matched in every case.
These timings exclude loading, worker transfer and rendering.

| Pipeline | Expanded rows | Expansion columns before → after | Full | Inferred |
| --- | ---: | ---: | ---: | ---: |
| GFF3 transcripts | 539 | 13 → 3 | 0.215 | 0.154 |
| GFF3 exon features | 29,880 | 16 → 3 | 5.477 | 2.926 |
| BAM mismatch summary | 120,649 | 26 → 7 | 50.094 | 35.784 |
| GISTIC lesions | 219 | 589 → 5 | 0.897 | 0.187 |
| Synthetic three-measure fold | 72,000 | 4 → 2 | 1.370 | 0.573 |

The GFF3 pipelines use the two field expansions and project from the GENCODE
example, with a chr5 176–178 Mb slice and synthetic lane values. GISTIC uses
the example's filtered lesion rows followed by fold, extract and project.
The synthetic fold requests only its last measure and sample. The mismatch
pipeline filters at quality 10 and groups by position, chromosome and bases
on a synthetic noisy 19 kb, 200× BAM window. Its previous manual hint took
36.020 ms. Inference primarily removes manual maintenance in the two BAM specs.

### Integration

In Chromium, GFF3, BAM and ONT produced matching counts on the main thread
and in workers. Raising the quality threshold to 35 reduced BAM mismatch
summary rows from 2,938 to 220 and ONT rows from 49,737 to 8,719. Reset
restored both and read picking worked. GISTIC rendered all 219 lesion rows
on the main thread. The existing worker subset excludes regexFold.

All 6,377 tests passed. Workspace types, lint, dependency, formatting and
release checks passed. Additional local comparisons covered sample collisions,
dictionaries, multiple files, conditional extraction and padding. No temporary
harness or sample data is included in the PR.
