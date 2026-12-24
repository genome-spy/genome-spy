# Mark-driven expansion projection (#815)

## Architecture and scope

The ONT investigation found that mark requirements alone reached no additional
expansions. Passing through identifiers, locus and formulas gave finite demand
at 16 more nodes in 22 example specs. This measures opportunity only. The worker
timing gain depended on replay work deferred to a separate PR.

Reuse the backward walk in columnar/graph.js and the existing
unitFieldRequirements used by worker placement. Like VegaFusion's exchange
boundary, worker outputs remain explicit. Keep this PR local to Core. No new
public settings, source pushdown, worker slot changes, example edits,
documentation or migration.

## One milestone

- After locus rewrites and initializeBoundViews in columnarViewBinding.js,
  supply each encoded unit collector's requirements to the graph. Include
  private mark, scale, facet, index and public reads. Union shared readers.
  Preserve previous readers on insertion. Keep whole records for dynamic
  consumers, selections, wildcard retention and unproven consumers.
- Under experimentalEncodedPublicFields only, pass demand through identifier
  (respect authored IDs), linearizeGenomicCoordinate and static formula (read
  inputs even if overwriting a field). Let flattenSequence use the existing
  projection-aware gather. Keep all ordinary and worker plans conservative.
  Avoid a second graph or any dependency on views in operators.
- Verify with headless composed examples including sequence expansion, locus,
  formula, private expression reads, whole records and later wider siblings.
  Compare public rows and scale results with worker execution. Exercise the
  existing worker export boundary without changing worker replay.
- Require equal missing-field errors including alternatives and spec locations
  across pruning modes and execution paths. Cover sparse and nested reads,
  retain and explicit schema limits. Prefer existing fallback on missing roots.
  Investigate how worker exports preserve row-specific suggestions.
- Run focused Vitest and Core static checks. Review downstream consumers and
  remove unnecessary plumbing. No open schema decisions. Defer window, lookup,
  active worker slots and source narrowing.

Tentative commit
`perf(core): propagate encoded mark requirements to expansions`.

## Review decisions

Keep new rules separate from inputFields used by interval sources and ordinary
plans. Bind collector demand lazily after encoders exist. Scale and index
accessors come from those same encoders. Check actual presence for requested
roots before dropping alternatives from a sparse block, including worker exports
shared by multiple selections.

## Completion

Implemented the milestone and addressed both reviews. Sparse requested columns
keep diagnostic alternatives. Worker packing checks compact selections
individually and shared backing columns once. Missing mismatch quality only
counts as generated when dense. Tests cover the ONT-style sequence branch, late
wildcard insertion, row-specific errors and specification locations. The Core
data, public record and specification error suites passed (1,083 tests), along
with Core TypeScript, lint on changed files and dependency checks. No remaining
tasks in this milestone. Worker replay and source projection remain separate.
