# Ribbon mark for synteny and Sankey diagrams

Design proposal for Core and the experimental WebGPU renderer. Base `c97ea9006`
includes [neighbor scales](https://github.com/genome-spy/genome-spy/pull/850)
and [mapped navigation](https://github.com/genome-spy/genome-spy/pull/857).
Implementation and the documentation replacement are future work.

## One row connects two directed intervals

Keep the two attachment points of a `link`. Give each a second boundary on that
attachment's scale. The distances between the boundaries determine the widths
independently. A reversed correspondence pinches through a crossing. Both lobes
represent the same datum.

### Synteny

Place this proposed unit between two aligned tracks in a `vconcat` with
`"spacing": 0` and `"resolve": { "scale": { "x": "independent" } }`. Each track
owns its locus scale, assembly, axis and zoom state. The connector reads both
tracks' live scales and gets all four positions from its own row.

```json
{
  "height": 100,
  "mark": { "type": "ribbon", "opacity": 0.5 },
  "encoding": {
    "x": {
      "chrom": "hg38_chrom",
      "pos": "hg38_start",
      "scale": { "neighbor": "above" }
    },
    "xEnd": { "chrom": "hg38_chrom", "pos": "hg38_end" },
    "x2": {
      "chrom": "mm10_chrom",
      "pos": "mm10_start",
      "scale": { "neighbor": "below" }
    },
    "x2End": { "chrom": "mm10_chrom", "pos": "mm10_end" }
  }
}
```

This uses the fields from
[the human–mouse data](../../examples/data/synteny-hg38-mm10.tsv). The first row
has descending mouse coordinates. Keep their order through linearization and
projection. Zooming the mouse track should move both mouse boundaries together
while both human boundaries stay fixed.

### Sankey diagrams

Layer horizontal ribbons underneath `rect` nodes on shared x and y scales. A
layout supplies the right edge of the source node, left edge of the target and
the two allocated vertical spans. A linear y scale gives equal values equal
heights at both ends.

```json
{
  "mark": { "type": "ribbon", "orient": "horizontal", "opacity": 0.55 },
  "encoding": {
    "x": { "field": "sourceRight", "type": "quantitative" },
    "x2": { "field": "targetLeft" },
    "y": { "field": "sourceStart", "type": "quantitative" },
    "yEnd": { "field": "sourceEnd" },
    "y2": { "field": "targetStart" },
    "y2End": { "field": "targetEnd" },
    "color": { "field": "source", "type": "nominal" }
  }
}
```

For example, split a source span of [0, 10] into [0, 6] and [6, 10]. Allocate
[2, 8] and [12, 16] at the destinations. Each flow keeps its thickness, even on
the bend when measured vertically. The mark also supports unequal widths when
the data calls for them.

A precomputed layout such as [d3-sankey](https://github.com/d3/d3-sankey) can
supply centers and widths. Convert each center to two boundaries with
`center ± width / 2`. For top-down layout coordinates apply the same y reversal
to the nodes and flows. No new dependency, graph traversal, node ordering,
balancing or stacking in the mark. An automatic layout transform would be a
separate feature.

## Grammar and scope

| `orient`             | Source interval | Target interval | Attachment positions and defaults |
| -------------------- | --------------- | --------------- | --------------------------------- |
| `vertical` (default) | `x` → `xEnd`    | `x2` → `x2End`  | `y` = 1, `y2` = 0                 |
| `horizontal`         | `y` → `yEnd`    | `y2` → `y2End`  | `x` = 0, `x2` = 1                 |

- Require both complete directed pairs on the interval axis. Give a spec-located
  error for missing boundaries or end channels on the wrong axis. Use a static
  orientation since it determines which channels exist. Attachment defaults are
  viewport fractions. Authors can encode those positions, including fields for
  multi-stage flows.
- Keep the `x`/`x2` and `y`/`y2` scale rules. The secondary position inherits
  the primary scale unless explicitly redirected with `scale.neighbor`. Each
  `End` inherits its own start's effective scale, including direct coordinates.
  Allow field, expression, datum, chrom/pos or value as appropriate to that
  coordinate space. No separate scale, type, axis or neighbor on an end. Apply
  `xOffset` and `yOffset` to both source boundaries and their `x2Offset` and
  `y2Offset` counterparts to both target boundaries.
- Follow ranged marks for index/locus coordinates. Use half-open edges (band
  zero) and resolve grouping gaps within each pair. A reversed pair still refers
  to the same interval. Never take the other track as a gap peer. For ordinary
  local scales include all four scaled boundaries in inferred domains. Borrowed
  positions contribute no axis or domain.
- `linkShape` supports `"diagonal"` (default) and `"line"`. Reuse normal
  `filled`, `color`, `fill`, `stroke`, `strokeWidth`, opacity channels,
  conditionals, tooltips and `order`. Start filled with no stroke, optional
  centered outline around the closed shape (`strokeWidth` defaults to 1 logical
  pixel). Keep quality automatic in the renderer initially. No `size`, inversion
  flag, arc, circular projection, triangle projection or individual corner
  offsets.
- A zero span at one attachment makes a taper. Two zero spans or coincident
  attachment positions have no area and produce no paint or pick. Opposite
  signed projected spans produce a twist. Sorting both data pairs breaks
  correspondence, including when a single scale is reversed.

[Gosling](https://gosling-lang.org/docs/visual-channel/) uses two endpoint pairs
for band links.
[gggenomes](https://thackl.github.io/gggenomes/reference/geom_link.html) offers
straight and curved filled connections. Keeping GenomeSpy's `x2` as the second
attachment makes converting a `link` straightforward and preserves the meaning
of neighbor references. A new `xTarget` scale, named cross-view references or a
generic polygon mark would duplicate existing scale ownership or require
preprocessing curves in data space.

## Integration in Core

Paths below are relative to `packages/core/src/` unless noted.

1. Add `RibbonProps`, config and defaults, encoding types, schema support and
   the `UnitView` mark entry. `marks/ribbon.js` owns normalization, validation,
   paint routing and semantic encoders. Keep defaults local so inherited
   unrelated channels and existing links retain their behavior. Define a narrow
   end type in `spec/channel.d.ts`. `Position2Def` admits `NeighborPositionDef`
   and axis options. Reject those on ends in both schema and runtime validation.
2. Distinguish an interval boundary's **attachment** (`x2End` → `x2`) from its
   **axis** (`x2End` → `x`). Use one small mapping in the encoder layer, keeping
   `getSecondaryChannel("x")` equal to `"x2"`. Preserve each boundary's accessor
   identity for fields, packing and tooltips. Avoid widening every two-endpoint
   API or introducing new axis names. Include ends in positional and scale
   guards and derived-type handling in `encoder/encoder.js`. Test that JSON key
   order is immaterial, including ends preceding their starts.
3. Extend `view/neighborScale.js` support to Cartesian ribbons. Resolve
   direction through the attachment, including secondary inheritance. Follow the
   existing binding path through `view/resolutionPlanner.js`,
   `UnitView.getEncodingScaleResolution`, `marks/mark.js` and
   `data/flowInit.js`. A borrowed end must be excluded wherever a borrowed start
   is excluded. Reuse visibility, aligned sibling checks, mutation guards, scale
   subscriptions and disposal. No lookups of siblings at draw time or cached
   copies of domains.
4. Include the ends in `view/flowBuilder.js` locus rewriting. Group by actual
   resolution and chromosome field, keeping distinct results even for identical
   field names in different assemblies. Use the resolved types before
   normalizing edges and gap peers in `marks/markUtils.js`. Check local domain
   registration, scale replacement, offsets, clipping and precision at large
   locus coordinates through real specs.
5. The existing x index only knows `x` and `x2`. Disable it for ribbons before
   sort/index planning. Set `buildIndex: false` on a normalized copy of `x` in
   `RibbonMark.fixEncoding` before `Mark.encoding` supplies its default, even
   when explicitly requested. Verify `view/flowBuilder.js`,
   `rendering/xIndex/markXIndex.js` and `rendering/webgl/gl/dataToVertices.js`
   all honor that single flag. Cull projected bounds using all four corners plus
   paint support. Both starts can be offscreen and the ribbon can still cover
   the viewport.
6. Handle the other two-coordinate consumers separately. For a common scale, use
   the min and max of all four data coordinates on the interval axis in
   `scales/viewportDomain.js`, `view/viewMutationApi.js` viewport reads and
   `search.js` projections. Supply the existing bounds contracts with a
   ribbon-specific pair of accessors. Compute extrema only where all four
   positions use a common comparable scale. Keep the perpendicular axis
   unchanged, and preserve the existing mixed-scale restrictions. A flow with
   both y spans [0, 10] must intersect [6, 8], fail a containment test there and
   give a [0, 10] search target. Exercise the columnar path as well as row
   reads.
7. Reuse row identity for hover, selection, picking and order. Follow link
   endpoint predicates in `selection/selectionPredicateTree.js`. Keep explicit
   `project` for mixed scales. For example, `{"project":{"x":"x2"}}` tests the
   target start. With one scale, use `endpoints` for the two starts by default.
   Document this distinction from geometric picking. Do not silently treat the
   two starts as the bounds of a single genomic interval. Full interval-overlap
   brushing would require a separate projection contract. In
   `tooltip/tooltipContext.js`, format both genomic spans in attachment order
   with each side's own assembly. Preserve the observed direction. Test a
   descending mouse interval and check that generated linearized fields stay
   hidden.
8. Leave `mapNavigation` off. Inversions and rearrangements violate the
   monotonic point correspondence required by `scales/mappedNavigation.js`.
   Reject opt-in on ribbons initially so the two starts cannot silently stand
   for the intervals. Keep mapped links working. No App state, bookmark, URL or
   new navigation API is needed.

Removal would delete the mark, renderer entries and examples, plus the four end
names, attachment mapping and their consumers. Check shared changes against that
list. Keep the existing view hierarchy, collector rows, renderer lifetimes and
primary/secondary axes intact.

## Rendering contract

In projected logical pixels call the source boundaries A, B and target
boundaries C, D. Trace A → B → D → C → A with straight attachment edges. The
sides join A to C and B to D. Draw them straight for `line`. For `diagonal` use
the link cubic with both control points halfway between the attachment lines
along the connection axis. Each side leaves and arrives perpendicular to those
lines. Use a round stroke join at corners and tapered tips to bound the outline.
The two sides cross without a join at an inversion. Apply clipping to the
resulting shape. Clamping offscreen corners to the viewport by default would
change the bend.

For signed widths `w0 = B − A` and `w1 = D − C` along the interval axis, the
width at parameter `t` is `(1 − s) w0 + s w1`. For linear segments `s = t`. For
diagonal sides `s = t²(3 − 2t)`. Opposite signs give a unique crossing at
`s = w0 / (w0 − w1)`. On tessellated paths insert a shared zero-width section
there, solving for `t` for a cubic. Accept either winding. Never blend the
crossing twice or draw an outline across the split. Test unequal widths so the
crossing is away from the midpoint.

- **Canvas2D and SVG.** Share an occurrence visitor under `rendering/immediate/`
  for projection, bounds and exact geometry. Reuse the diagonal construction in
  `geometry/linkGeometry.js`. Extend range projection to accept the correct
  boundary pair. Emit one closed native path with even-odd fill and optional
  stroke per occurrence. Register Canvas software picking separately in
  `rendering/canvas2d/picking/renderers/`. Feed the software rasterizer convex
  cells from paired samples split at the crossing. Use its stroke primitives for
  the contour only. Include visible-instance counting, vector export and hybrid
  SVG runs.
- **WebGL2.** Follow the instanced link delegate. Project six coordinates from
  retained inputs in the shader. Bind scale and gap resources by effective
  attachment, with independent data accessors and declaration order. Generate a
  strip of paired samples, splitting twists as above. Cover the exterior and
  centered stroke in logical pixels with antialiasing, including the attachment
  edges. Avoid seams, interior triangle strokes and duplicate alpha at the
  pinch. Verify attribute limits for six positions plus offsets, paint,
  selection and ID. Reuse normal and picking passes, placement ranges and
  data-change uploads.
- **WebGPU.** Build a generic public `marks/ribbon` in
  `packages/webgpu-renderer` with typed channels, retained properties, a WGSL
  program, picking and one standalone story. Use the same geometry contract and
  renderer-owned coverage. Only `rendering/webgpu/` imports it in Core.
  Translate through `webGpuMarkAdapter.js`, including the ends in
  `webGpuSurface.js` shared mapping and update checks. Keep GPU programs,
  buffers, scale mappings and disposal backend-owned. No Core grammar in the
  renderer and no CPU tessellation on pan or zoom.

### Risks and open questions

Main risks are high magnification, coverage at the pinch and adjacent
translucent flows. Compare against exact SVG silhouettes and representative
interior, edge and outside samples. Verify reversed winding, asymmetric twists,
taper, extreme zoom, clipping, transparent paint and overlap order. Test
stroke-only hits and interior misses on all live backends. Check for bleed or
seams where Sankey spans meet. If fixed subdivision visibly facets a magnified
edge, concentrate samples in the visible region before considering a public
`segments` override. The open implementation questions are the subdivision
budget that keeps magnified curves smooth and whether packed attributes are
needed to fit the WebGL2 device limit. Resolve both with the actual retained
draw and pick paths before exposing controls.

## Delivery and acceptance

One coordinated feature branch. Each step builds on the previous work. Release
only once the mark works across all renderers.

1. **Core and immediate rendering.** Implement the grammar, binding and geometry
   through Canvas, software picking and SVG. Extend `view/neighborScale.test.js`
   and focused schema and rendering tests. Verify independent assemblies, local
   extrema present only in end fields, half-open bounds and a field-driven
   horizontal flow. Cover invalid pairs, hidden neighbors and inherited
   secondary scales. Test a horizontal `hconcat` borrowing left and right y
   scales as a counterpart to the synteny example. Verify the tooltip, viewport
   and search cases above, mixed-scale predicate diagnostics and `mapNavigation`
   rejection. Write the specification JSDoc with the grammar. Tentative commit —
   `feat(core): connect directed intervals with a ribbon mark`.
2. **Retained rendering.** Deliver the WebGL delegate, standalone WebGPU
   capability, story and Core adapter. Exercise actual GPU draws and picks,
   retained domain updates, a clipped twist and the offscreen-start case. Extend
   the browser fixture in `packages/core/tests/neighborScale.playwright.js`
   across Canvas, WebGL and WebGPU. Verify PNG and hybrid export against the
   same settled layout. Document the renderer API in its types. Tentative commit
   — `feat(core): render and pick ribbons on WebGL and WebGPU`.
3. **Examples and integration, after renderer support.** Add a mark reference, a
   small precomputed Sankey with split and merged flows and a simpler synteny
   example. Replace
   `examples/docs/grammar/composition/concat/variant-columns.json` and its
   tracked `.png` preview with `synteny.json` and a fresh preview. Use two short
   synthetic tracks, a few paired intervals and one inversion. In
   `docs/grammar/composition/concat.md` show only the neighbor encodings needed,
   update the supported marks and remove the later B/C reference under mapped
   navigation. Keep `mapped-ld.json` for that separate feature. No migration for
   existing specs. Add one Core minor feature changeset with the implementation.
   Tentative commit —
   `docs(core): illustrate neighbor scales and Sankey flows with ribbons`.

Finally render the two small examples and the real human–mouse data. Pan and
zoom each track separately, hide and restore one track, pick both lobes and miss
the empty wedges. Confirm a Sankey split meets its node edges before and after
resize. Verify scale reuse on the middle assembly of a three-track chain and
rerun existing neighbor, mapped-link and link coverage. Run focused Vitest,
browser and WebGPU tests, affected type/lint checks, schema and docs builds,
story build and release checks. Keep this plan for draft review and retire it
before merge.
