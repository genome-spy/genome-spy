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

## WebGPU measurement

The 64-paragraph Lorem ipsum example at 24 px and a 1920 px limit produced
4,416 width calls and scanned 471,227 characters. TrueType pair positioning
repeated font-table lookups and allocated adjustments for each pair. A static
font now shares immutable adjustments across measurement and glyph layout,
clearing its map at 4,096 pairs. This bounds retained memory independently of
the number of slider values or unique strings.

Local Node comparison using the renderer's DefaultFont.ttf, alternating raw
and cached pair positioning with the same glyphs, verified identical wrapped
strings. Median milliseconds for seven warm runs after two warmups follow.

| Width | Raw | Cached |
| --- | ---: | ---: |
| 950 | 29.64 | 4.85 |
| 1920 | 48.82 | 7.65 |
| 3840 | 89.45 | 13.80 |

These are wrapping times without GPU drawing or browser layout. Chromium with
WebGPU confirmed that changing line height alone caused zero width calls.
The repeated-prefix cost still matters on long inputs with few repeated pairs.

## Incremental width measurement

Chrome sampling during font-size changes attributed about 79% of non-idle
samples to TrueType line measurement. V8 optimized glyph and pair lookups.
Repeated candidate scans dominated even after optimization. Wrapping now
passes fresh scratch space for each growing line. WebGL and WebGPU resume at
the previous UTF-16 boundary in font units. WebGPU carries the last glyph ID
for pair adjustments. Native providers can ignore the state and measure the
entire candidate. A fitting line still returns before allocating state.

In Chrome 159 with the prepared WebGPU font, 64 copies of the example
paragraph and alternating 24 and 25 px sizes, the median of 30 warm wraps
at a 1920 px limit fell from 5.4 to 0.8 ms. At 3840 px it fell from 10.3
to 0.8 ms. Separate comparisons against complete measurement matched for
5,000 randomized cases per GPU provider. V8 traces in Node 26 still showed
startup deoptimizations and none during 90 subsequent wraps after warmup.
