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

- [ ] **Nested lists**. In field-based `flatten`, gather only required parents.
  Trace all source paths plus inherited demand through consecutive expansions.
  Exclude aliases and index from inheritance, keep computing every expansion,
  preserve padding and root-list behavior. Verify both GFF3 annotation
  pipelines, sibling demand and late readers. Measure rows and time.
  Tentative commit — `perf(core): skip unused parent fields in flatten`.
- [ ] **Mismatches**. Reuse the CIGAR field gatherer for `alignmentMismatches`.
  Preserve optional inherited baseQuality when a generated score is missing.
  Keep explicit lists and test collisions and sparse inputs. Remove only the two
  summary hints. Compare against full and manual versions on BAM data.
  Tentative commit — `perf(core): infer inherited mismatch fields`.
- [ ] **Folds**. Discover the complete per-file layout before omitting retained
  columns or unneeded value arrays. Preserve all patterns, missing combinations,
  sample order, dictionaries, label collisions and skipRegex. Keep the key
  available. Trace strict regexExtract reads through the GISTIC project,
  keeping conditional overwrites conservative. Verify unmatched patterns,
  late readers, multiple measures and actual GISTIC output. Measure both wide
  and small folds before judging usefulness.
  Tentative commit — `perf(core): skip unused columns after regexFold layout discovery`.
- [ ] Compare main/worker outputs, verify examples, run focused and integration
  checks, inspect the combined cost and decide the PR split. Retire this plan
  after recording results.

Plan review confirmed the existing planner suffices. Subtract generated names
before adding list roots, use block keys for sparse parents and permit absent
baseQuality in mismatch shapes. Keep fold discovery wide and retain original
measure indices. Verify samples unique to an omitted measure and key collisions.
