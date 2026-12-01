# Simplify scale-domain subscriptions and categorical accumulation

Completed in `5b72c30cd`, with follow-up simplifications on the same branch.
[Issue #790](https://github.com/genome-spy/genome-spy/issues/790)

## Implemented

- Each scale binds one subscription per eligible readout. Domain-inert accessors
  and scale-dependent inferred domains retain their eligibility rules. Bindings
  release subscriptions on rebind and disposal.
- Ordinary and viewport domain reads and subscription registrations use the
  readout contract without accessor keys. The planner still deduplicates reads
  by source identity and keeps mark-provided cache keys. The t-SNE benchmark
  hook forwards the current arguments and labels timings by domain type.
- The planner groups categorical contributions by readout in first-use order.
  Nominal and ordinal domains share an insertion-ordered accumulator with
  distinct type tags.
- The internal architecture note records readout-level subscription ownership.

## Verification and disposition

Headless Core tests cover duplicate and distinct accessor contributions,
domain-inert and detached views, subscription disposal, and observer ordering.
Planner and scale tests cover grouped categorical unions, explicit category
order, dictionary-backed reads, viewport updates, and raster cache identity.

The App follow-up superseded the planned sample discovery check through the
unbound scale reader. Its integration test now drives sample discovery during
real subtree initialization and verifies first-seen IDs across independent
tracks. Unbound scale-domain inspection retains coverage in Core.

The final branch passed 5,859 Vitest tests, workspace TypeScript checks, lint,
dataflow dependency checks, and release policy validation. The App sample
discovery fix has a patch changeset. Core's changes are internal refactors.
