# Window and lookup projection (#815, 9c)

## Fit and scope

The ONT pileup needs manual copy lists for 15 CIGAR and five mismatch fields. A
scratch prototype inferred 15 and four with encoded public rows. The two
remaining barriers are window operations on neighboring reads and a lookup of
chromosome sizes. Keep both in the existing backward planner in
columnar/graph.js, shared by local execution and worker/region.js. As with
column pruning in relational engines, account for grouping, sorting and join
keys. GenomeSpy also checks for lookup output collisions per row. Preserve that
behavior, including the point where errors occur.

## One milestone

- Use collectorProjection only, as in #929. No schema, source requests, worker
  protocol, public example, or 1.x policy changes. No migration.
- In window.js use prepareWindow's actual field bindings, group and sort paths.
  Include reads when outputs replace inputs. Cover joinaggregate through its
  shared implementation. Execute every operation.
- In lookup.js support explicit values on non-self lookups only. Keep the side
  wide and primary keys required. Carry output names backward as keep-if-present
  fields even when no reader uses the output. Treating them as required would
  disable pruning on ordinary rows. Omitting them would hide collisions. Keep
  unknown operators and implicit/self lookups wide.
- Graph combines required and conditional names for shared readers. Required
  wins for diagnostics. Reuse normal cache invalidation when either grows. Use
  the same input mapping to avoid leaking conditional names through closed
  schemas. At expansion, filter by both sets while validating missing and sparse
  values only for required names. Preserve explicit copy limits.
- Cover missing fields, collisions (including a later reader), shared expansions
  and nested keys. Check local and worker behavior, public rows and actual
  pruning. Replay the ONT spec with synthetic reads and both lists removed only
  in memory. Compare mark inputs, public rows and scale domains. Run Core data
  and diagnostic tests, static checks and release checks. Update internal
  architecture notes if the projection contract changes.

Risks include optional names promoted to required by a sibling and aliases
overwriting upstream input fields. Avoid separate schema inference or
binding-level transform checks. Review the simplest representation for the two
kinds of demand. No open public contract decisions.

Tentative commit
`perf(core): propagate expansion fields through windows and lookups`.

## Plan review

Use a pair of required and retained sets on each projected expansion. Retained
names include all required roots and any conditional names. Compare both on
widening. Keep the existing per-row collision check after filters and treat
output aliases literally. Map both sets with the same operator rule so project
and aggregate still close their schemas.

## Completion

Both reviews completed. The implementation uses the same mapping for required
and retained roots, sharing the set in the ordinary case. A late reader
promoting a conditional name to required now has regression coverage, as do
sparse collisions before and after filtering. All 1,091 focused tests, Core
TypeScript, dependency, changed-file lint and release checks passed.

On the headless ONT recipe with a synthetic soft clip, mismatch, insertion,
deletion and reference skip, inferred fields matched all 15 CIGAR entries and
four mismatch entries. Strand was unused in the latter. Main and in-process
worker snapshots matched with and without both lists, including public rows,
mark inputs and x, y and color data domains. No public spec changes, migration
or release note are needed for this internal testing option. No remaining tasks
in this milestone.
