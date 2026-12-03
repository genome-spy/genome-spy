# GPU-linked brushing through data fields

An interval brush in one scatterplot should recolor the same rows in another
scatterplot whose axes encode different fields. In the paired UMAP example, the
RNA brush tests `rna_x` and `rna_y` in both panels. Each panel draws its own
embedding. Selected points keep their organ colors, and other points become
light gray. Clearing the brush restores the full color view.

The linked recoloring path must update only selection state and request a
redraw. For the two scatterplot marks, brush updates must produce zero dataflow
replays, point-buffer writes, per-row CPU membership scans, and GPU readbacks.
Initial loading and actual data replacement can populate the GPU inputs. Account
for the brush rectangle's bounded single-row pipeline and existing picking work
separately when tracing the gesture.
[Brush rectangle spec](../../packages/core/src/view/gridView/selectionRectSpec.js#L60)
·
[Picking dispatch](../../packages/core/src/genomeSpy/interactionController.js#L469)

## Draft status

The branch implements direct field projections on WebGL and WebGPU, including
`"project": "source"` for a quantitative positional brush declared in a single
unit view. The public paired example combines two brushes with `test.and`.

Two renderer cases remain open before merge:

- Reuse a positional attribute for a raw field only when its resolved
  representation preserves the raw floating-point value. An explicit index
  scale can pack a quantitative position as an integer.
- Let WebGPU bind separate bounds when one brush component is tested against
  both a raw floating-point field and a high-precision position in the same mark.

## Grammar and semantics

Extend the destination mark's existing interval `project` mapping to accept an
explicit field target in addition to the existing channel target. The following
proposal shows the ATAC color encoding.

```json
{
  "condition": {
    "param": "rnaBrush",
    "project": {
      "x": { "field": "rna_x" },
      "y": { "field": "rna_y" }
    },
    "field": "organ",
    "type": "nominal"
  },
  "value": "lightgray"
}
```

Declare the shared parameter on the concat and keep the interval declaration on
RNA with `select: {"type": "interval", "encodings": ["x", "y"]}` and
`push: "outer"`. Ordinary channel-based membership suffices for the RNA plot.
`project` controls which values the consuming mark reads. The interval state,
brush geometry, and destination positional scales follow their existing
contracts. Each consumer needs the relevant columns in its own published data.

- Accept field targets for declared quantitative positional components. Require
  each explicit projection to cover all declared components, and preserve the
  existing validation for channel targets, including projections that mix the
  two target kinds. Keep categorical, gradient, index, and locus projection
  support as it is. Raster cell membership stays on its existing grid-extent
  path and rejects direct field targets in this increment.
- Field targets test a single raw value with the existing half-open comparison.
  Match both active intervals for an XY brush. Preserve `empty` behavior and the
  existing handling of incomplete and collapsed brushes. Report a missing column
  with the authored `project.<component>.field` location, including through
  named predicates. Reuse the quantitative field accessor's finite-value
  normalization. A null, nonnumeric, or nonfinite row value becomes `NaN` before
  numeric packing and does not match an active interval in any renderer.
  [Quantitative accessor](../../packages/core/src/encoder/accessor.js#L97) Use
  the normal quantitative precision within each renderer, with the same
  representation for encoded and predicate-only values on a given GPU backend.
- Apply the shared projection to direct predicates, named and composed
  predicates, and existing conditional order where supported. Appearance
  predicates should preserve matching points during semantic zoom through the
  existing sampling path. Order-only predicates keep their current sampling
  behavior. Conditional order is optional for the paired spec and can paint the
  colored points last in dense overlaps.
- A clickable organ legend can bind directly to the conditional organ-color
  branch through the existing categorical legend support.

## Ownership and implementation

Core owns validation and the resolved predicate. Extend the existing normalized
tree and resolve each component once against the source selection capability and
the consumer's input. Record the row field and its input identity in the
resolved projection. Derive a raw field's comparison representation from the
declaring brush, including when the consumer lacks that positional scale. Keep
the existing representation choice for channel projections. Keep the existing
slot and scope behavior for `push: "outer"`, the embed API, and App provenance.
The existing host compiler already reads projection fields and is the shared
place to make Canvas2D and SVG use the same membership rules.
[Predicate grammar](../../packages/core/src/spec/channel.d.ts#L344) ·
[Predicate resolution and host compiler](../../packages/core/src/selection/selectionPredicateTree.js#L223)
·
[Selection capability](../../packages/core/src/paramRuntime/viewParamRuntime.js#L197)

Reuse the mark's existing nonvisual input mechanism, which already carries
generated categorical legend inputs. Plan the predicate-only numeric inputs from
appearance and order predicates before renderer setup. Use stable internal input
identities and deduplicate by field and compatible numeric representation.
Preserve the legend input's categorical encoding and prevent raw inputs from
contributing visual scales or domains. Read the fields through the same
published blocks, selections, and facet order as the mark's position and color
columns. This keeps alignment across upstream filtering, sorting, faceting, and
data replacement.
[Existing nonvisual legend input](../../packages/core/src/view/legend/legendBinding.js#L196)
·
[Renderer-neutral ownership](../../packages/core/docs/architecture/rendering.md)

- **WebGL** — Include the numeric inputs in the existing geometry and shader
  attribute paths. Bind GLSL comparisons to those attributes through the
  existing conditional encoder. Key the interval uniform bindings by parameter,
  component, and comparison representation so a raw `f32` leaf and a legacy
  high-precision channel leaf can consume the same brush within one mark. Reuse
  a slot for compatible consumers and give both representations the same
  existing empty-selection policy. Share an already packed attribute when its
  representation is compatible. Upload new series through the existing mark data
  revision path and retain normal renderer-owned disposal.
  [Attributes and uniforms](../../packages/core/src/rendering/webgl/marks/webGlMark.js#L207)
  ·
  [Column packing](../../packages/core/src/rendering/webgl/gl/dataToVertices.js#L202)
- **WebGPU** — Extend the Core adapter's nonvisual input translation to forward
  numeric `f32` series in addition to its categorical `u32` inputs. Use the
  renderer's public `inputs` and interval projection contracts. Keep raw input
  series in the existing retained replacement path. Brush changes use the
  existing interval selection slot setter.
  [Core adapter](../../packages/core/src/rendering/webgpu/webGpuMarkAdapter.js#L243)
  ·
  [Series replacement](../../packages/core/src/rendering/webgpu/webGpuSurface.js#L1037)
  ·
  [Renderer selection contract](../../packages/webgpu-renderer/docs/retained-updates.md#updating-selections)

This keeps brush state in the parameter runtime and field data in resources
owned by their renderer. Removing field projection would remove the new grammar
target, its resolution branch, and the numeric input wiring. Existing channel
predicates, categorical legend inputs, and the current dataflow and selection
slots would still serve their existing callers.

## Evidence and tradeoffs

The earlier browser prototype using filtered layers matched the same 4,021 cell
IDs in both views. A 373,568-cell brush took about 320 ms to update those layers
in one check. The separate Chrome probe used the WebGPU renderer's public API to
recolor points using two nonvisual numeric inputs, then moved and cleared the
interval through its retained selection slot. That verified the renderer
primitive. Core integration and full-cohort frame time still need measurement.

The target design keeps row membership on GPU and adds two 32-bit columns to the
ATAC point data, about 6.2 MiB for 815,777 points before overhead. The extra
attribute and render cost still needs measurement. Keep the existing
encoded-channel projection behavior and opt in to raw fields per consumer, as
the same brush can intentionally test each view's own axis fields today.
deck.gl's retained filter values and independently updated ranges are a useful
precedent for the rendering pattern.
[deck.gl DataFilterExtension](https://deck.gl/docs/api-reference/extensions/data-filter-extension)

## Milestones

1. **Resolve raw interval inputs in Core and render on WebGL.** Extend the
   grammar, named and logical predicate handling, validation, and host
   comparison. Bind predicate-only numeric inputs to WebGL without changing mark
   positions, picking, or scale resolution. Extend the grammar reference and
   generate both schemas. Validate Core and App schemas and runtime handling of
   successful field and mixed maps, incomplete or extra component maps,
   malformed field targets, and unsupported projection types. Check authored
   diagnostic locations. Use a two-view fixture with deliberately different
   axes, representable boundary values, invalid row values in a brush spanning
   zero, and uniform-only updates. Re-run the existing endpoint and legend
   selection coverage. Tentative commit
   `feat(core): project interval selections onto data fields`.
2. **Carry numeric inputs through the retained WebGPU adapter.** Verify
   conditional color and conditional order through the public renderer API. Test
   that data replacement repacks inputs in the same row order as positions,
   while subsequent brush updates call the selection slot and leave the series
   in place. Add a public, synthetic linked-scatterplot example and assess the
   Core changeset for the complete change. Keep release delivery together with
   the WebGL milestone. Tentative commit
   `feat(core): support field-projected brushes in WebGPU`.

## Integration acceptance

- In a synthetic two-panel example, change, clear, and move the shared brush.
  Both panels highlight the same rows at their own coordinates, and clearing
  restores the palette. Verify half-open bounds, empty and incomplete intervals,
  collapsed intervals, `empty: false`, and missing values on WebGL, WebGPU, and
  the host rendering paths. Test a mark with no corresponding positional scale
  and a mark whose composed predicate uses the same component through both a raw
  field and a high-precision legacy channel. Use overlapping points to verify
  conditional order and picking. Re-run the public endpoint brushes example and
  a categorical legend case for adjacent behavior.
- Verify that sorted or filtered input, independent pan and zoom, and
  replacement data preserve field alignment and scale behavior. Confirm the
  latest selection applies after a genuine data replacement, and confirm
  ordinary picking and tooltip data remain tied to the plotted row.
- Load the private paired UMAP data locally and compare a narrow brush with one
  covering hundreds of thousands of cells. Check matching cell IDs independently
  of each panel's sort order. Instrument the retained GPU paths to distinguish
  initial or replacement uploads from brush-driven uniform writes. Require
  unchanged collectors and point-series revisions for the two scatterplots, with
  zero point rebuilds, uploads, membership scans or readbacks attributable to
  linked coloring. Measure existing brush chrome and pick activity separately.
  Record interaction frame times for both GPU backends after loading has
  settled. Use the public synthetic example for durable regression coverage and
  keep the private data in its original checkout.
