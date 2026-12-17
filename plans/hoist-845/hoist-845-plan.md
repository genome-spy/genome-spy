# Reuse scale calculations within columnar blocks

[Issue 845](https://github.com/genome-spy/genome-spy/issues/845) targets
repeated computation and array copies during formula and filter scans. The
initial measurements favor a small allowlist covering expensive scale reads.
Lifetime constants (#585), sharing across blocks, and general JavaScript purity
inference are out of scope.

## Architecture and decisions

- Keep lowering and facet binding in src/data/columnar/expressions/compile.js
  and subscriptions in src/data/columnarOperators.js, relative to packages/core.
  Only src/utils/expression.js owns helper semantics and generated loops. Reuse
  Vega Expression's function generators and the already bound scale callees.
  Keep the ordinary evaluator and dependency discovery unchanged.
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

## Single milestone

Proposed commit
`perf(core): reuse scale calculations in columnar expression loops`.

Verify dense and selected formulas and filters, skipped and empty selections,
changed inputs, identity, volatility and errors. Exercise the two-axis viewport
predicate from examples/core/transforms/displace2d/stress.json. Compare elapsed
time and scale snapshot counts on large blocks against the unoptimized version,
including a control without candidates. Check Core types, lint and release
metadata. Ship a patch improvement note. No grammar documentation changes.

## Verification results

Implemented the scale-specific subset. In Node 26, compared the bound operators
with 6edc33fb3 using a linear scale and lightweight scale resolutions. Median of
13 timed runs after five warmups, with 262,144 rows and alternating order.

| Dense scan                                           | Before (ms) | After (ms) | Snapshots before and after |
| ---------------------------------------------------- | ----------: | ---------: | -------------------------- |
| Strand offset                                        |        7.87 |       0.56 | 262,144 to 1               |
| Strand offset filter                                 |        7.57 |       0.45 | 262,144 to 1               |
| Two-axis viewport formula                            |       12.54 |       0.89 | 393,238 to 2               |
| Formula with a numeric parameter instead of the span |       0.260 |      0.261 | 0 to 0                     |

Dense and quarter-selected results matched, including physical indices. Separate
operator checks varied facet metadata, width, offset and range. Snapshot counts
measure getter calls that copy arrays. These measurements exclude browser
rendering and compilation. Scale-bearing block expressions pay one extra parse
at setup to avoid retaining syntax trees in ordinary accessors. The expression
and transform suites passed along with Core types, focused lint and release
checks.
