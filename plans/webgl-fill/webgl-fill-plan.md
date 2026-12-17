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

Keep changes in Core's `src/rendering/webgl/`. Semantic marks, columnar
readouts, encoders, stable category IDs and other renderers keep their
contracts. Use `marks/instancedStrip.js`, as links and ribbons already do.
Retain `WebGLMark` resource disposal, buffer capacity reuse and range map
migration. Draw offsets, facet ranges and x indices must all count instances for
instanced marks, including picking and the WebGL2 attribute-offset fallback. No
new required extension, sharing across layers, incremental updates, grammar
changes or drawing benchmarks. No migration or documentation changes are needed.
Include a Core patch note for faster data updates.

## Milestones

Keep each change only on a measurable win for its target workload. Profile again
after changing the representation. Use V8 feedback if results are ambiguous.

1. `perf(core): upload one WebGL instance per rectangle`. Use a four-corner
   strip generated from vertex ID. Remove repeated pushes and update interval
   and gradient legend coverage. Check composition, uniform-only marks, faceting
   and both draw paths. Keep fallback offsets on the mark's own VAO. Chrome here
   lacks base instance support, so also check the extension call with a nonzero
   offset in a focused test.
2. `perf(core): instance WebGL rules and arrows`. Replace the shared rule
   builder and per-vertex position and side attributes with strip corners. Keep
   the dash texture binding, caps, directions and order passes. Check arrow
   direction, dashed lines and short-read overlays.
3. `perf(core): upload one WebGL instance per glyph`. Keep BMFont layout and
   store both opposite corners of the geometry and texture rectangles. Select
   corners in GLSL. Preserve spaces, multi-character labels, logo letters,
   formatting, width, font texture and alignment. Test actual emitted ranges,
   glyph corners and text opacity.
4. `perf(core): fill WebGL attributes directly from columnar blocks`. Remove
   pending-value and push dispatch where possible. Measure direct fills for
   dense scalar fields. Keep row order, normalization, dictionary handling, high
   precision splits, selections, sparse diagnostics and expression record reuse.
   Check point, link and ribbon consumers as well as BAM.
5. `perf(core): streamline WebGL x indexing for sorted intervals`. If still
   significant, measure skipping repetitive bin updates for sorted inputs within
   one bin in `gl/vertexRangeIndex.js`. Preserve half-open endpoints, point
   ranges, out-of-domain clamping, unordered fallback and facet offsets. Reject
   if the simpler instance layout already resolves this cost.

## Final checks

Compare HG002 and both synthetic BAMs with master in fresh Chrome processes,
reporting warm medians through upload submission and through fence completion,
plus bytes. Compare normalized attribute and range hashes including 513 queries
per indexed mark across mapping quality changes. Preserve empty range sentinels
when translating vertex counts to instance counts. Check rendered output and
WebGL errors separately, including selection and nonzero offsets. Run relevant
Core unit and browser tests and static and release checks. Get independent
integration review, address findings, trim production lines and benchmark the
final code. Record discarded experiments and remaining risks before merge.
