# Responsive text implementation

The two milestones share typography resolution and keep the string transforms
in one column loop. The headless first draw, browser resize, picking and
temporary SVG layout checks worked through the existing parameter propagation
path. No layout or renderer changes were needed.

Independent review and the workspace suite caught a benchmark using the old
internal factory. Migrated that caller and verified all four layout operator
tests. Direct source imports of `createTruncateText` must migrate to
`createTextTransform` in `data/columnar/transforms/textTransform.js` or the
columnar barrel. Pass the compiler before the locator. The JSON forms remain
compatible. TypeScript users extending the former `TruncateTextParams`
interface can intersect with the union or extend `SizedTruncateTextParams`.

## Verification and cost

The final pass selects the fitting function at binding time, puts the ellipsis
default in the font helper and skips a second scan for changed lines. Compared
with 934f51486, Vite Core grows by 537 minified bytes (234 gzip) for static ES
imports and 528 bytes (239 gzip) for UMD. The simplification saved 48 minified
bytes. Gzip moved by only one to three bytes in the other direction.

A local Node check timed the column operator with deterministic headless font
metrics at 14 px, alternating adjacent pixel limits. Median of seven runs after
two warmups for 100,000 distinct labels was about 3 ms for short identifiers,
10 ms for fitting captions and 55 ms to wrap the same captions at 120 px.
These timings exclude layout, rendering and browser font measurement. A paint
parameter update caused zero new measurements. Widening the available space
restored the input with one measurement in a single-row test.

Keep the whole-line fast path. No cache was added for unique labels. Measuring
successive prefixes remains expensive on unusually long lines. A stress check
with 100 strings of about 500 short words and a 3800 px limit took about 29 ms.
Revisit line search or caching if real workloads involve prose or many repeated
labels. Guide wrapping and layout feedback remain outside this change.
