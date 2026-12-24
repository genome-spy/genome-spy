# Active worker projections (#815)

## Scope and ownership

In the ONT prototype, reserving every possible worker output kept 26 columns
through soft-clip expansion even when 12 active readers needed 11. The measured
local processor median fell from 26.88 to 20.53 ms with active planning. Recheck
on the merged graph before drawing performance conclusions.

Keep the explicit exchange boundary used by Core (see the VegaFusion precedent
in the columnar operator guide). Placement already proves which terminal outputs
have a fixed set of fields. DeferredWork appends active indices and owns request
identity and publication. Reuse those contracts in worker/region.js and
Graph.planProjections. Avoid a new protocol, speculative source reads or an
optimizer in the view binding.

## One milestone

- For recipes with encoded terminal projections, plan from active collectors
  when subscriptions grow. Preserve fixed output indices, including index zero.
  Keep unproven readers wide when active. Preserve default and named policies.
  Forward the identifier projection through tableRunner's grant wrapper.
- A later reader of an eligible intermediate requests the full relation. Reuse
  retained input and normal graph invalidation to replay only as needed. Keep
  prior outputs mapped to their original slots. Never let a narrow reply satisfy
  a new reader. Preserve existing progress for older parameters and rejection of
  obsolete input revisions. Test ID grants, failure isolation and lookup or
  hidden sibling interactions. Sibling replay can resample rows. Cross-replay
  selection identity remains #924.
- Verify with the real processor and headless worker fixtures, including sparse
  diagnostics, scale inputs, late visibility, parameter updates, disposal and
  stale results. Compare all ONT outputs and time the same prepacked synthetic
  workload. Run relevant Core tests and static checks. Update the worker
  architecture note. No migration or example edits.

Existing projected terminal exports cannot acquire additional readers under the
placement proof. Changing an active terminal request, arbitrary worker
insertion, window/lookup inference, source narrowing and public defaults are
separate work. Verify the placement proof and fallback on review.

Tentative commit `perf(core): plan worker expansions from active outputs`.

## Plan review

Placement reserves the pre-identifier input for future local readers. Use the
fixed request index for each newly appended collector, including nonsequential
subscriptions. Test both direct column reads and real placement. Keep scheduling
and acceptance rules in DeferredWork unchanged.

## Completion

Implemented the milestone using existing messages and collector callbacks. Both
reviews completed. Restored coverage of the original summary-only path and
checked late activation during data replacement. All 1,086 focused tests, Core
TypeScript, lint on changed JS, and release checks passed. The internal testing
option has no release impact. Updated the architecture note.

For the synthetic ONT workload (512 reads with 128 clipped bases per read), all
12 output tables matched. Local worker processor medians were 32.92 ms before
and 23.86 ms after, alternating over 19 samples after five warmups. A single
2,048-base clip showed inconsistent gains across runs. Measurements exclude
loading, transfer and rendering. No remaining tasks in this milestone.
