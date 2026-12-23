# Projection pruning follow-up milestones

Return to the [main plan](projection-pruning-plan.md) for milestones 1–5, the
[public contract](projection-pruning-plan.md#contracts-to-preserve-across-milestones)
and the
[shared verification criteria](projection-pruning-plan.md#verification-and-release-gates).

Choose these independently when a measured workload warrants them. The first
three address different reasons for keeping data wide. Milestone 6 recovers
columns from an existing result. Milestone 7 exposes a previously inaccessible
relation. Milestone 8 recomputes columns from a retained input. Only milestone
11 may need to fetch the input again. Closed `regexFold` branches can skip
directly to milestone 10 after milestone 4.

## 6. Widen an existing export without reloading or replaying the worker

- **Discarded from PR #921.** Start with an already exportable relation, a full table in the worker and
      direct readers or local paths covered by milestone 4. Use the same binding
      path for first visibility and
      [insertion](../../packages/core/src/view/viewMutationApi.js). Union each
      new reader's needs with accepted and pending demand. Opaque readers
      request the full logical output. A covered request sends nothing. Include
      the generated local tail in this analysis. Track coordinate inputs, sort
      keys and preserved picking IDs before assuming a simple unit can consume a
      narrow export.
- **Discarded from PR #921.** Make changes observable to
      [DeferredWork](../../packages/core/src/data/columnar/deferredWork.js),
      [tableClient](../../packages/core/src/data/worker/tableClient.js) and
      [tableRunner](../../packages/core/src/data/worker/tableRunner.js).
      Dispatch wider requests even for an active slot at the same revision.
      Capture the field set per job, including after recipe installation and
      while waiting for ID grants. Omit the accepted revision for a slot whose
      stored fields cannot satisfy the job. Reject stale or incomplete replies.
- **Discarded from PR #921.** Check the **installed** snapshot before publishing provisional progress.
      An uncovered slot stays pending until the wider result arrives. Gate
      before local transforms,
      [readout notifications](../../packages/core/src/data/columnarReadout.js)
      and eager `subtreeDataReady`. Keep unrelated slots live. Use the existing
      lazy readiness rules. Avoid per-reader versions of the graph.
- **Discarded from PR #921.** Protect existing readers from demand-only replay. The
      [graph cache](../../packages/core/src/data/columnar/graph.js) compares
      input identities. Even a `project` dropping the new field may rerun a
      downstream `formula(random())`,
      [sample](../../packages/core/src/data/columnar/transforms/sample.js) or
      identifier allocation. Treat unknown replay behavior conservatively. Keep
      the upstream slot wide from the outset when a downstream path cannot
      safely rerun. If such a path attaches later, widen before its first
      evaluation. Apply the same rule to intermediate replay and source
      widening. Preserve normal recomputation on real input or parameter
      changes.
- **Verify** siblings reading `x` and `z`, then attach a reader retaining
  previously unloaded `_y`. Hold the reply. No incomplete rows, invalid-field
  diagnostic, first data notification or eager ready event may reach that
  reader. Repeat with a local unary transform, a job paused for IDs and a second
  request in flight. Check cancellation, removal, subset reuse and unchanged
  worker computation. Reproduce the
  [random draw probe](prototype-findings.md#review-probes) with a deterministic
  spy. Assert unchanged values and no extra draws.
- **Document** revision reuse, completion and first-show behavior in the
  dataflow architecture notes. Keep the protocol internal.
- **Commit** `feat(core): widen active worker exports when new readers attach`

## 7. Enable additional container insertion points where needed

- **Discarded from PR #921.** Treat this as a separate extension of supported insertions. Existing
      exports already support late readers. If adding more insertion points
      proves costly, retain today's clear error at unsupported boundaries.
- **Discarded from PR #921.** In [worker placement](../../packages/core/src/data/worker/placement.js)
      reserve one inactive slot per distinct relation exposed by a mutable layer
      or concat. Reuse
      [deferred region planning](../../packages/core/src/data/columnar/deferredRegion.js),
      existing publications and source slots. Keep storage in the worker.
      Activate with the reader's actual request from milestone 6 on the first
      dispatch. Sending every column first can recreate the clip failure. If a
      direct reader cannot yet be served safely, defer this extension.
- **Verify** local children under `cigar-summary`, `read-layers` and
  `soft-clip-bases` in a reduced headless fixture and a separate worker. No
  extra initial tables. On the bounded clip, inspect the first base-only reply
  and a refresh after removal. Activated slots persist, so neither should
  contain the unused whole clip. Check reinsertion, disposal and rejection of
  new steps in an installed worker.
- **Document** first use in
  [worker execution](../../docs/api/worker-execution.md). Preserve execution
  inheritance, explicit placement and availability rules.
- **Commit** `feat(core): reserve worker outputs for mutable view containers`

## 8. Prove replay on one mutable CIGAR branch

- **Discarded from PR #921.** Use the milestone 4 operators and a retained full input. Enable inferred
      gathering on one mutable `flattenCigar` relation with a depth consumer. A
      newly visible child needing `name` should grow the copy list. A worker
      test can use a single pass-through `publish` to expose the relation
      without milestone 7. Include its input in the demand walk and keep the
      existing validation of unpartitioned tables.
- **Discarded from PR #921.** Trace back to the nearest retained input covering the new request.
      Invalidate affected cached results on demand growth even if source values
      did not change. Send revised copy requirements to the existing worker
      step. Keep operator identity, the fixed recipe and ordinary graph
      settlement. Reuse milestone 6 readiness and replay safeguards. Keep a full
      intermediate where these guarantees are unavailable.
- **Verify** first show and insertion locally and across a worker, with and
  without a concurrent parameter change. Recover the column without refetch.
  Check unaffected siblings, stable selections and keys, valid picking IDs, no
  extra random draws, and a negative case with authored `copyFields`.
- **Document** which intermediate results can be recovered in the dataflow
  architecture notes. Record the measured cost of first show and steady state.
- **Commit**
  `perf(core): replay a CIGAR expansion when a reader needs more fields`

## 9. Extend inference to more operators and expansions

- **Discarded from PR #921.** Add rules as needed for `formula`, authored linearization and identifiers,
      `window`, `pileup`, `stack`, `lookup` and shared publications. Track
      primary and side requirements separately. Preserve self-lookup semantics,
      key and output collision checks, explicit projections, grouping,
      filtering, ordering, parameter values and facet bindings. Preserve a whole
      input when a rule is incomplete.
- **Discarded from PR #921.** Apply inferred copy sets to
      [sequence expansion](../../packages/core/src/data/columnar/transforms/expandBlock.js)
      and
      [alignment mismatches](../../packages/core/src/data/columnar/transforms/alignmentMismatches.js).
      Distinguish inputs read during expansion from inherited values. Account
      for existing `baseQuality` when a generated score is absent and
      first-emitting parent shape across blocks. Never widen beyond an author's
      explicit cap.
- **Verify** each extension with a measured case. Include sparse quality
  fallback, duplicate lookup diagnostics, named publications, shared inputs and
  a lazy first-show branch. Check equivalent local and worker results and run
  the milestone 8 replay checks for every newly mutable path.
- **Document** expansion inference and migration from `copyFields` in the
  affected references. Deprecate only after parity is demonstrated. Continue
  accepting existing lists. Use `project` for deliberate schema limits and
  `retain` for API access. Schedule removal separately.
- **Commit**
  `perf(core): infer inherited fields for sequence and mismatch expansions`

## 10. Skip unused values in `regexFold`

- **Discarded from PR #921.** Start with closed consumers using milestone 4. At a mutable output keep
      full results until milestone 8 supports replay there. Keep the input
      intact through
      [layout discovery](../../packages/core/src/data/columnar/transforms/regexFold.js).
      Preserve first nonempty block, first logical row, cell presence, file
      identity, pattern and field order, captured sample union, validation of
      every pattern and current duplicate resolution. `skipRegex` affects
      passthrough fields. Use original pattern indices when binding the
      requested outputs.
- **Discarded from PR #921.** Omit unneeded passthrough arrays and folded value readers after layout
      discovery. Preserve sample count and order even for key-only or count-only
      consumers. Keep keys when internally required. Fall back to the full
      operator on ambiguous output collisions. Keep the transform local and any
      upstream worker export feeding it wide. No reader-side regex inference in
      this scope.
- **Verify** `c_a, b_a, b_b, a_b` yields `c, b, a` even when only the second
  value is requested. Include a missing unused pattern, empty first block,
  reordered sparse selections, distinct files, dictionary and nested values, and
  a later request for the omitted value. Count avoided lazy reads. Compare
  against the existing `skipRegex` option on an App workload.
- **Document** discovery and passthrough semantics in
  [regexFold](../../docs/grammar/transform/regex-fold.md).
- **Commit**
  `perf(core): skip unused regexFold values after discovering samples`

## 11. Widen source requests on first use

- **Discarded from PR #921.** Start with a single BAM window or site-only VCF load after milestones 5
      and 6. Require milestone 8 only where intermediate replay is needed.
      Extend the same demand growth to source connections. Reuse
      [visibility initialization](../../packages/core/src/genomeSpy/viewDataVisibility.js),
      source readiness, load cancellation and worker resident-input acceptance.
      Count required producers, including hidden ones used by visible views,
      legends, named datasets and active side inputs. Defer a truly unused
      hidden subtree until its first activation. Treat insertion the same way.
- **Discarded from PR #921.** When a request is already covered, attach without loading. Otherwise union
      precisely with the accepted and pending requirements. If they cannot be
      determined, widen the affected input to all available fields. First try
      retained inputs. If insufficient, reload the current window or eager input
      with the larger request even if spatial coverage already matches. Union
      inferred needs within the immutable connection from milestone 5. Never
      rekey an inferred request into an existing authored projection.
- **Discarded from PR #921.** Accept only results covering the current descriptor, window and demand.
      Preserve existing readers on an accepted snapshot when existing mechanisms
      allow it. New readers wait. If independent readiness would require
      parallel graphs or elaborate rollback, use the standard pending state for
      affected readers. Do not mix columns from different loads. A failed
      widening must surface through the existing initialization and error paths.
      A stale completion cannot satisfy the new reader or overwrite wider data.
- **Verify** start with depth only, then reveal a branch needing `seq` and
  insert one needing `qual`. With a closed sites-only branch or the strict
  policy, defer VCF sample decoding until the genotype matrix appears. Compare
  against a direct 1.x reader. Check subset reuse, repeated toggles, opaque
  fallback, a pending pan, failure, cancellation, disposal, normal retry and key
  restoration. Widen an inferred Parquet request from `x` to `x, y` at the same
  URL as a separate explicit `x, y` request. Dispose owners in both orders and
  check the surviving connection. Hiding or removing a reader never shrinks the
  live projection in 1.x.
- **Document** first-show latency, inserted views and readiness in
  [view APIs](../../docs/api/views.md) and worker execution. Explain the
  unchanged restrictions on new transforms in installed workers.
- **Commit** `feat(core): widen source projections for newly required views`
