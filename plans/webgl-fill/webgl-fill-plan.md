# Faster WebGL buffer preparation

## What the profile shows

Replay the published BAM readouts in
`examples/docs/examples/genomic-data/bam-read-alignments.json` on local master
`7774dd414`, using Chrome 159 on Apple M5 Metal. Call each data mark's real
`updateGraphicsData` on warm retained buffers and wait for a WebGL fence after
uploads. Keep data loading, transforms, layout and draw calls outside the timed
section. Instrumented medians for the local 100 kb synthetic BAMs at depth 200
were 61 ms for short reads (379,700 mark rows, 60 MB) and 118 ms for long reads
(780,589 rows, 119 MB). These counts include each layer consuming the same data.

On long reads, pushers took 40% of sampled CPU time, x indexing 7% and
`bufferSubData` 4%. Rectangles spent about 54 ms building geometry and text 45
ms. On short reads the arrow layer alone took 26 ms to build. Each of these
builders writes six copies of the same encoded values. Tuning upload hints or
retaining larger CPU buffers would leave that work intact.

## Scope and ownership

Preserve the six-vertex layout and ordinary draw calls for rectangles, rules,
arrows and glyphs. Discard the original instancing proposal. Base-instance
support is optional and rebinding attributes for hundreds of sample facets can
hurt App CNV heatmap performance. Leave the existing link and ribbon draw paths
alone. No cross-track sharing or rendering benchmarks.

Core's `src/rendering/webgl/` owns this work. Keep semantic marks, columnar
readouts, encoders, stable category IDs and other renderers unchanged. Preserve
`WebGLMark` buffer reuse, resource lifetimes, range migration, order and
picking. No migration or documentation changes. Add a Core patch note.

## Milestones

Keep only measured wins and commit each separately. Use V8 feedback if a hot
path is inconclusive.

1. `perf(core): derive rule and arrow corners from WebGL vertex IDs`. Use the
   same six-vertex repetition as rectangles, including degenerate endpoints.
   Remove the two redundant side and position buffers. Check arrow direction,
   dashes, short reads and sample facet diagnostics.
2. `perf(core): write WebGL attributes directly into vertex arrays`. Replace
   pending values and the push dispatcher with direct scalar and
   split-coordinate writes. Emit text coordinates and UVs directly for each
   visible glyph, retaining BMFont layout and one encoding evaluation per
   nonempty string. Preserve space advances, formatting, logo letters,
   alignment, width and capacity. Check point, link and ribbon consumers,
   selected blocks, mixed-length strings and all-uniform geometry.
3. `perf(core): fill repeated WebGL attributes from dense columns`. Measure
   tight block loops for eligible flat fields. Keep normalization, selection
   order, dictionary validity, category interning order, missing field
   diagnostics, expression record reuse and large-coordinate handling. Avoid
   bypassing any observable accessor work.
4. `perf(core): index WebGL geometry by primitive`. Inspect the first vertex of
   each complete six-vertex group for x indexing. Keep offsets in vertex units,
   including repeated runs and nonzero facet starts. Check unordered fallback,
   split positions, half-open intervals and point marks. Consider a single-bin
   shortcut only if profiling still justifies it.

## Integration checks

Compare HG002 and both synthetic BAMs with master in fresh Chrome processes,
reporting warm medians through upload submission and through fence completion
plus bytes. Hash all retained attributes and range results including 513 queries
per indexed mark across mapping quality changes. Compare rendered output and
WebGL errors separately. Exercise a many-sample App heatmap based on
`examples/app/copy-numbers.json`, including nonzero draw offsets. Run relevant
Core and App tests, browser checks, static and release checks. Get independent
final review, address findings, trim production lines and benchmark the final
code. Record discarded experiments before merge.
