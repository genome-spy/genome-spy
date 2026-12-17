# Reuse invariant calculations within columnar blocks

[Issue 845](https://github.com/genome-spy/genome-spy/issues/845) targets
repeated computation and array copies during formula and filter scans. The
initial measurements favor a small allowlist covering expensive scale reads.
Lifetime constants (#585), sharing across blocks, and general JavaScript purity
inference are out of scope.

## Architecture and decisions

- Keep lowering and facet binding in src/data/columnar/expressions/compile.js
  and subscriptions in src/data/columnarOperators.js, relative to packages/core.
  src/utils/expression.js owns helper binding and loops.
  src/utils/blockExpression.js owns the optimization. Reuse Vega Expression's
  function generators and the already bound scale callees. Keep the ordinary
  evaluator and dependency discovery unchanged.
- Prefer the largest supported scalar call such as span(range('x')) over caching
  an intermediate array. Allow domain and range snapshots only as private inputs
  to known read-only consumers such as inrange. Preserve escaping objects,
  volatile calls, and arguments with row-dependent work.
- Initialize locals lazily at the original call sites. An eager prelude could
  throw on skipped branches or before an earlier error. Per-invocation locals
  expire automatically and see fresh scale, parameter, layout and facet values.
  Leave other expressions, dictionary fast paths and row fallback alone.
- No new grammar, renderer, graph state, persistence or migration. Remove the
  block code generation optimization to revert. Cross-block reuse would add
  invalidation complexity for little expected benefit.

## Completed scope

The generated formula and filter loops now reuse eligible calculations within
each block. Review identified a compatibility issue with ignored arguments.
Candidate code generation now runs only when Vega consumes the argument.
A regression test covers an unbound scale in an ignored argument alongside
a live calculation. The Core patch changeset is included. No grammar changes
or migration are needed.

All planned checks passed, including the two-axis viewport predicate from
examples/core/transforms/displace2d/stress.json. There are no outstanding
tasks. Cross-block caching was discarded for this change because per-block
reuse already removes nearly all repeated snapshots in the measured scans.

## Revision after review

Implemented in `perf(core): reuse invariant scalar expressions in block loops`.
Replace scale-specific generator hooks with bottom-up classification of the
block AST. Only approved deterministic calls qualify. Propagate invariance
through arithmetic and select the largest scalar subtree containing expensive
work. Treat datum, arbitrary property reads, unknown functions, volatile calls
and object construction as barriers. A fresh scale snapshot can only be shared
at an explicitly read-only argument position. A parameter object can have
observable coercion, so check primitive inputs per invocation and evaluate
affected work per row otherwise. Keep the lazy assignment and use Vega's
generator for every subtree.

Separate purity from cost. An early version cached every eligible call. For a
dense formula with sqrt(width * height), that raised the median from 0.21 to
0.65 ms. Cheap math can join a larger cached expression but only scale reads,
hypot and tickStep initiate reuse.

## Verification results

Compared the bound operators with 6edc33fb3 on Node 26 using a linear scale and
lightweight scale resolutions. Median of 13 timed runs after five warmups, with
262,144 rows and alternating order.

| Dense scan                                           | Before (ms) | After (ms) | Snapshots before and after |
| ---------------------------------------------------- | ----------: | ---------: | -------------------------- |
| Strand offset                                        |        8.07 |       0.68 | 262,144 to 1               |
| Strand offset filter                                 |        7.95 |       0.50 | 262,144 to 1               |
| Two-axis viewport formula                            |       13.32 |       1.01 | 393,238 to 2               |
| Nested absolute range span divided by height         |        8.19 |       0.79 | 262,144 to 1               |
| Formula with hypot                                   |        1.42 |       0.70 | 0 to 0                     |
| Formula with sqrt                                    |        0.25 |       0.23 | 0 to 0                     |
| Formula with a numeric parameter instead of the span |       0.275 |      0.274 | 0 to 0                     |

Dense and quarter-selected results matched, including physical indices. Separate
operator checks varied facet metadata, width, offset and range. Snapshot counts
measure getter calls that copy arrays. These measurements exclude browser
rendering and compilation. Potentially eligible block expressions pay one extra
parse at setup to avoid retaining syntax trees in ordinary accessors. The
expression and transform suites passed along with Core types, focused lint and
release checks.
