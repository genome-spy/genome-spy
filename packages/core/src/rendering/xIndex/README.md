# Renderer-neutral x indexing

This folder maps sorted x/x2 data intervals to contiguous integer ranges owned
by a renderer adapter. It deliberately has no renderer resources or lifecycle.

`buildMarkXIndex` reuses Core's existing allocation-free binned-range utility.
`createMarkXIndexSpec` and `resolveMarkXIndexQuery` centralize eligibility and
the live query. The query includes one viewport of guard space on both sides;
exact geometry culling remains renderer-owned. Geometry extending farther than a
viewport from its x coordinate is outside this optimization's guarantee.

Eligibility follows encoder compatibility and the geometry's x envelope. Clipped
spans remain indexable, while clamped anchors require a full-range fallback.
Endpoint-bounded link shapes are eligible; generic arcs and expression-driven
link shapes fall back because endpoint coordinates do not prove their bounds.
Cache owners share the same eligibility check before reading live zoom extents.

Bins span the first start through the final row’s end in logical order. Earlier
intervals extending farther right and queries beyond the data clamp to the last
bin. Degenerate extents and indexes with no interior bins keep the scale extent.

Canvas2D queries the facet before reading records. For rect, rule, tick, point,
arrow and text marks with simple field and constant encodings, drawing and
picking borrow one datum per block. Its getters read the current physical row.
Visitors must consume it synchronously. Other cases, including conditional order
and nested fields, reuse a materialized range while it covers the query.

The Core WebGPU adapter indexes its packed instance ranges. Both can use
worker-prepared bins for a sorted facet with distinct x and x2 fields. The
lookup adds the current placement offset to the facet's row bounds. The index
follows the exact block array to the published facet, so changes to row order
invalidate it. If fields or the zoom extent differ, the adapter builds its own
index. WebGPU retains its binary search for sorted points.

WebGL retains its private vertex index as a behavioral compatibility oracle, and
SVG does not use viewport-dependent indexing.
