# Use an adjacent view’s scale for a positional encoding

Design for
[GenomeSpy #849](https://github.com/genome-spy/genome-spy/issues/849). Each row
of connector data describes two endpoints. Today a field on `x2` shares the
scale of `x`, even when the fields represent a genomic locus and a column
number. Allow either endpoint to use the live primary scale resolution of an
adjacent plot. Keep the data and the choice of fields in the connector.

## Two examples to build

### Genomic positions to matrix columns

Use a zero-spacing `vconcat` with independent x scales. Its three children are a
stack of genomic tracks sharing x, a connector, and a downward-facing triangle
raster with an index scale. The connector can be as small as this fragment, with
data inherited from the parent.

```json
{
  "height": 65,
  "mark": { "type": "link", "linkShape": "diagonal" },
  "encoding": {
    "x": { "chrom": "chrom", "pos": "pos", "scale": { "neighbor": "above" } },
    "x2": { "field": "index", "scale": { "neighbor": "below" } },
    "y": { "value": 1 },
    "y2": { "value": 0 },
    "tooltip": [{ "field": "variantId" }]
  }
}
```

Build this from inline data using the raster and projection grammar on master.
Give a synthetic contig `chrA` 1,000 bases. Place five variants A–E at
zero-based positions 100, 105, 105, 460 and 900, with distinct indices 0–4. Plot
points above and connect to the centers of the five diagonal cells below. The
two variants at 105 must fan out to different columns. Supply a separate
constant symmetric 5 × 5 [raster tile](../../docs/grammar/mark/raster.md) with a
distinctive off-diagonal pair, origin 0, step 1 on both dimensions, unpadded
index x domain `[0, 4]` (inclusive) and both dimension types set to index. The
[triangle projection](../../docs/grammar/projection.md) uses x for both inputs.
With the full domain visible, expect column centers at 10%, 30%, 50%, 70% and
90% of the plot width.

The
[discussion of #841](https://github.com/genome-spy/genome-spy/pull/841#issuecomment-7738745276)
motivates this example. Keep the LD recipe and its pending PRs out of this work.
Keep the table and matrix fixed during navigation to isolate endpoint mapping.
Selecting variants, slicing matrices, smoothing ranks and calculating LD are
separate problems. A second headless case swaps the lower panel for stacked
tracks sharing a band scale keyed by variant ID.

### Parallel coordinates

Reproduce the seven dimensions and appearance of
[Vega’s cars chart](https://vega.github.io/vega/examples/parallel-coordinates/)
using `vega-datasets/cars.json` through the
[shared example convention](../../examples/README.md). Filter once above the
composition for truthy horsepower and fuel economy (392 of 406 cars). Derive
`YearNumber` with `parseInt(datum.Year, 10)` from the ISO date strings. Use the
original order of Cylinders, Displacement, `Weight_in_lbs`, Horsepower,
Acceleration, `Miles_per_Gallon` and Year. Give each dimension a linear y scale
with `zero: false` and `nice: true`. Format years as integers with a minimum
tick step of one.

Let six equal spans fill the container with `spacing: 0` and independent y
scales in an `hconcat`. Use `config` for the shared rule, scale, axis and title
defaults. Let the axes choose tick counts. Each span draws one thin steel-blue
rule per car at 30% opacity, spanning x values 0 to 1. Its left endpoint owns
the local dimension. Its right endpoint reads the next dimension from the
same row. For example, the first segment uses

```json
{
  "y": {
    "field": "Cylinders",
    "type": "quantitative",
    "scale": { "zero": false, "nice": true }
  },
  "y2": { "field": "Displacement", "scale": { "neighbor": "right" } }
}
```

A seventh, zero-width point view with invisible points owns Year. Use left axes
above the lines, `overhang: { "left": false }` after the first view and bottom
view titles anchored at the start and aligned right. Reserve padding for the
first title. This keeps ticks left of each dimension without separating the
segments. Verify all seven axes including Year on the retained backends. Use a
one-pixel terminal plot if a backend drops zero-width guides. Disable picking on
its invisible points.

**Feasibility check on master (`481c8c45d`).** The existing headless renderer
laid out the seven axes and exported the 392 cars as 2,352 SVG segments. All
adjoining endpoints matched at SVG precision. This static check converted each
right value into the left scale’s units using fixed domains. Replace those
conversions with `neighbor` in the proposed example. Enable zoom on the interior
axes to verify that the joins hold as the domains change. Do not require
identical line joins or one SVG path per car. Picking returns the selected
segment’s car, with the original row fields.

## Grammar and ownership

- Extend positional definitions in
  [channel.d.ts](../../packages/core/src/spec/channel.d.ts) with a distinct
  `scale: { neighbor: ... }` alternative. Keep it out of the general `Scale`
  configuration, view-level `scales`, and offset channels. In a `vconcat`, x and
  x2 accept `above` or `below`. In an `hconcat`, y and y2 accept `left` or
  `right`. Use the neighbor's x or y respectively.
- Limit the first version to Cartesian `rule`, `link` and `arrow` endpoints and
  primary positions on `point` for layered endpoint markers. Support fields,
  datum, expressions and chrom/pos positions. Keep the source accessor, origin,
  parameter scope, offset and band anchor local. Derive the type from the
  target. Reject conflicting types, non-locus chrom/pos targets, scale
  configuration mixed with a reference, local axis configuration and references
  on visual `value` definitions. Diagnose unsupported marks and projections
  before normalization can erase the authored reference.
- Preserve current semantics without a reference. A secondary field, datum or
  expression without its own scale follows the effective primary, even when that
  primary borrows. Respect existing direct datum and visual value exceptions.
  Preserve the existing visual-primary/scaled-secondary check. For rule or arrow
  shorthand that would need a borrowed type to choose a zero baseline, require
  explicit endpoints. Test mark defaults and inherited definitions after layer
  overrides.
- A reference reads the target's live mapping including reversal, viewport,
  padding, grouping gaps and assembly. It contributes no scale properties,
  domain values, guide titles, axes or navigation state. Zoom and brush gestures
  stay with the ordinary plot scales. A segment with its own local primary scale
  retains normal navigation. Authoring `resolve.scale` still determines sharing.
  Both concat directions share the aligned scale by default, so the examples
  explicitly request independence.

[Vega-Lite](https://vega.github.io/vega-lite/docs/encoding.html) provides the
familiar default for secondary channels.
[Vega's parallel coordinates](https://vega.github.io/vega/examples/parallel-coordinates/)
select named scales per dimension. GenomeSpy already has the plot structure that
identifies these dimensions. Strict adjacency keeps imported examples reusable
and avoids global scale names and
[scope lookup](https://github.com/genome-spy/genome-spy/issues/352). Copying
domains into independently configured scales would lose mapping identity. No new
expression scope, scale registry, mark type or App bookmark format is needed.
Interval ribbons and anchored navigation in the
[gbdraw example](https://gbdraw.app/gallery/BGC0000708-BGC0000713) remain
separate extensions.

## Strict sibling adjacency

1. From the consuming unit, walk through enclosing layers to the direct child of
   the nearest authored horizontal or vertical concat. Use its ordered
   `children` after imports resolve. Ignore generated guides, annotations,
   rendering order and visibility. Do not cross a concat boundary, wrap, or
   search for a sibling farther away. Reject a missing neighbor, wrong
   orientation, general grid, facet, surround or transposed boundary with a
   diagnostic at the referring channel.
2. Ask the adjacent child for its ordinary primary resolution. A unit, layer or
   same-direction nested concat must expose a single usable mapping over the
   aligned interval. `View.getScaleResolution` walks up the tree, so a hit alone
   can be misleading. Verify that the target explicitly owns a scale or has an
   ordinary primary encoding in the proposed hierarchy. Check that the
   participating tracks share the candidate and the layout has a single plot
   interval. This also covers owners before a pending insertion is registered.
   Reject a layer with independent x scales and an unrelated ancestor x, even if
   it has just one child. Independent guides alone do not disqualify a shared
   scale. Reject direct scales and chains through borrowed primaries. A normal
   primary on B can serve A while B's secondary borrows from C, as in the cars
   chart.
3. Scale output is relative to the consumer's plot. A side-by-side pair of
   subplots sharing x still has two x intervals. Reject such a target in a
   vertical stack. Use the existing
   [grid](../../packages/core/src/view/gridView/gridView.js) plot slots and
   alignment insets, including nested axes. Exclude independent layout scrolling
   along the borrowed dimension. Require aligned plot edges. A triangle target
   can expose its horizontal scale to a Cartesian connector. Avoid
   screen-coordinate conversion and a new layout pass.
4. Bind against declaration order even when hidden. If a target sibling is
   hidden, omit the affected mark from drawing, picking and export until it
   returns. Keep independently visible layers, local scale ownership and the
   original binding intact. Use the target's own visibility, avoiding recursive
   checks of whether its marks can currently draw. Suppress the mark in
   `UnitView.arrange` so the target can retain normal deferred loading through
   `genomeSpy/viewDataInit.js`. A hidden target at startup must be able to
   publish its first inferred domain when shown.

## Implementation milestones

Paths below are relative to [Core source](../../packages/core/src/). Land the
public feature together once the backends and mutation checks agree.

Keep the grammar, sibling lookup and edit checks in Core's specification and
view code. Renderers need only the effective mapping for each endpoint. They
should never traverse siblings. This isolates the public syntax from the
renderer changes and lets other callers of ordinary scale lookup remain
unchanged.

### 1. Bind endpoints without changing ownership

Tentative commit
`feat(core): resolve positional encodings against adjacent plots`

- During construction, `UnitView.resolve` and `view/resolutionPlanner.js` must
  skip borrowed definitions for both scale and guide registration, including
  secondaries following a borrowed primary. Skip before primary channel
  normalization. Keep ordinary registrations and `resolutionChannel` remapping
  intact. Avoid annotating shared inherited spec objects.
- Resolve forward references once the authored siblings and typed view scales
  exist. Use `view/gridView/guideViewSync.js` after `attachViewLevelScaleProps`
  and before generated guides or data initialization, shared by browser and
  headless startup. Validate assembly requirements before materializing scales.
- Keep a small binding per borrowed endpoint on the consuming unit, keyed by
  exact channel, with the target sibling and `ScaleResolution`. Provide one
  encoding lookup falling back to `View.getScaleResolution` for ordinary
  channels. Keep the latter's ancestor semantics for expressions, guides, lazy
  sources, interaction routing and API lookup. Never put borrowed resolutions
  into the consumer's owned `resolutions.scale` map. Ownership there implies
  disposal, initialization and name enumeration.
- Route `encoder/encoder.js`, `marks/mark.js` mapping subscriptions and
  `data/columnarViewBinding.js` dictionary hints through the encoding lookup.
  Reuse `getMappingRef()` and existing consumer disposers across physical scale
  replacement. In `data/flowInit.js` bind domain inputs for participating
  resolutions only. A consumer must never seed or refresh a target domain.
- For automatic chrom/pos linearization in `view/flowBuilder.js` and
  `data/columnarViewBinding.js`, group by actual mapping and chromosome input.
  Pass the correct assembly to each generated operation. Disambiguate generated
  fields for identical input names across assemblies or offsets. Keep explicit
  transform channel semantics and the columnar operator API unchanged.
- Verify using the real headless path. Cover forward and backward references,
  independent domain inference with an outlier in connector data, unchanged
  owner axes, a reused input under different assemblies and failures with
  precise spec locations. Include an independent sibling beneath a shared
  ancestor and a consumer at a nested concat edge that must not escape to the
  outer concat. Check schema acceptance and rejection alongside existing direct
  and secondary encodings. Document the grammar in spec JSDoc and regenerate
  schema artifacts. Existing specs need no migration.

### 2. Preserve bindings across edits

Tentative commit
`feat(core): protect adjacent scale bindings during view mutations`

- Validate the proposed child order before committing insert, move or remove
  through `view/concatView.js`, `view/layerView.js` and
  `view/containerMutationHelper.js`. Account for the separate move path.
  Inserted consumers resolve against their prospective siblings, including
  inherited definitions inside a layer, before initializing their encoders. Use
  the existing insertion cleanup for failures.
- Each surviving reference must retain its adjacent child and the same valid
  resolution. Check only affected relationships on hierarchy edits, including
  changes inside target layers and concats. Removing the last contributing
  subtree can destroy an inferred resolution even when its host survives. Check
  remaining authored members before disposal in coordination with
  `scales/scaleResolution.js`. Generated guides and borrowers cannot keep it
  alive. A typed scale owned by its host survives an empty container.
- Allow edits elsewhere, reordering inside a target, adding/removing compatible
  tracks, editing connector layers, removing a consumer or removing both sides
  in one subtree. Release bindings with the consumer. Preserve existing
  declaration restrictions and failed-edit cleanup. No automatic retargeting.
- Extend headless mutation tests through the public views API. Verify unchanged
  order, mappings and draw output after a rejected edit, successful edits before
  and after the pair, last-member removal with inferred versus typed scales,
  hide/show including initially hidden targets and disposal of the whole chart.
  Document the edit restrictions in the views API reference.

### 3. Render and interact with independently mapped endpoints

Tentative commit
`feat(core): project and pick endpoints with distinct positional scales`

- `Mark.encoding` caches fixups before siblings exist. Defer mapping-dependent
  decisions for borrowed positions until bindings are available, including after
  locus rewrites. In `marks/markUtils.js` and `marks/ruleLikeEncoding.js`
  reserve half-open interval and gap peer logic for a common mapping. Mixed
  endpoints default to individual band centers. Resolve default clipping after
  binding and include a zoomable secondary. Respect explicit clip and clamp.
- Skip automatic x sorting and range culling for mixed x pairs. A segment can
  cross the plot with its first endpoint outside. The shared Canvas/WebGPU check
  in `rendering/xIndex/markXIndex.js` already excludes distinct physical scales.
  Apply the same guard to WebGL in `gl/dataToVertices.js`. For a point or both
  ends using one borrowed x, use its actual resolution for sorting, index bounds
  and lookup in `view/flowBuilder.js`, `markXIndex.js` and `webGlMark.js`.
  Preserve the fast path for ordinary intervals.
- Canvas2D and SVG already use both encoders via
  `rendering/immediate/markEncoding.js`. Check gap and band handling there. In
  WebGL, decouple the GLSL resource key from physical axis in
  `gl/glslScaleGenerator.js`, `marks/webGlMark.js` and `rendererResources.js`.
  Emit independent uniforms, categorical textures, padding and gap bindings
  where needed. Retain the shared path for equal resolutions. Share field
  buffers only when packing and category indexing agree, including wide loci. In
  `gl/indexGaps.js` derive the extent from the axis, so a y2 resource uses
  height. Include secondary-only gaps in shader guards and helper ordering.
- In `rendering/webgpu/webGpuMarkAdapter.js` use the effective resolution for
  channel configuration, categorical mapping, resource revisions and selection
  inputs. Stay within the public renderer API. Keep positioning on the GPU
  during navigation and reuse the same bindings for picking and visible paint.
- In `selection/selectionPredicateTree.js` require explicit interval projection
  on a mixed axis, even for two numeric scales. Validate the selected endpoint
  and use its representation for predicates and ordering on every backend. In
  particular WebGL must type bounds from the projected input, which can be x2
  for an x brush. Keep ordinary point picking. Format locus tooltips per
  endpoint in `tooltip/tooltipContext.js`. In `search.js` report unsupported
  projection for mixed pairs. Never manufacture an interval from different
  coordinate systems.
- In `view/viewMutationApi.js`, preserve `scope: "all"`. Reject viewport or
  named brush reads that would test a mixed pair as an interval. Likewise reject
  viewport-derived domains that require that mixed axis in
  `scales/viewportDomain.js`. For unambiguous single-scale reads use the
  effective resolution and track the same dependency. Cover both successful and
  unsupported reads through the public API.
- Compare SVG endpoint coordinates and Canvas draw calls with actual neighbor
  positions after zoom, category reorder and resize. Check browser WebGL and
  WebGPU output and picking, including distinct domains of the same type, a
  shared field with different category orders, a visible crossing with an
  offscreen source and a gapped y2 in a non-square plot. Retain existing
  interval tests. Document projection, clipping and navigation behavior with the
  examples below.

## Integration and delivery

- Add the two offline examples under `examples/docs/grammar/composition/`. Link
  them from the composition and scale references. Explain how to keep plot edges
  together using spacing and inside axes. Add one Core minor changeset covering
  the feature. No edits to the dataset package or LD recipe.
- Verify both examples through the shared example tests and at two widths in the
  browser. Pan the locus axis and check the lower centers remain fixed, then
  zoom the index axis and check the genomic endpoints. In the band case, reorder
  variant IDs and mutate both nested stacks. For cars, follow one row across all
  seven axes and zoom Horsepower. Only the two ends meeting at Horsepower should
  move. Repeat with a layered segment. Test an interior y brush declared on the
  Horsepower view using `push: "outer"` with the parameter in the parent. Use
  `project: { "y": "y2" }` on the preceding segment and `project: "source"` for
  matching cars across the plot. Confirm ordinary shared-axis intervals still
  render and pick as before.
- Use focused Vitest suites with `--reporter=agent`, Core browser tests for
  retained rendering and input, affected TypeScript and lint checks,
  `npm run check:dataflow`, schema generation, docs validation and release
  checks. Resolve any renderer contract gaps before publishing the grammar.

## Implementation and review results

All three milestones are implemented. The review added checks for nested plot
edges, premature baseline inference, chains through typed scales and secondary
scale options. Categorical point selections and App field metadata now read the
effective scale. A concat tracks its own consumers so edits can be validated
locally. Edits that remove the final flexible track and leave a shorter fixed
span are rejected when the existing geometry makes that predictable. Actual plot
edges are checked after arrangement, including dynamic sizes and resizes.

The matrix follows the available width with an aspect ratio of two. Curved
links connect the genomic positions to the matrix columns. The cars example
filled its container at widths of 640 and 840 pixels. Titles can overlap at
narrow widths. The zero-width Year view worked without a fallback.

In a layered version of the cars example, a Horsepower brush with explicit
endpoint and source projections highlighted matching cars. All 1,960 interior
joins of the 2,352 exported segments matched after zoom in WebGL, WebGPU and
Canvas sessions. Independent locus and index zoom moved only the corresponding
ends of the synthetic connectors. Browser tests also cover picking after zoom
and showing a hidden target with a gapped, reorderable categorical scale.

## Final review and retirement

The three milestones and both examples are complete. The final review found
that point sampling still followed the local zoom when a point borrowed a
neighbor's primary scale. Sampling and WebGPU visibility now use the same
scale as the encoder. A regression test verifies that doubling the neighbor's
zoom raises the sampling fraction from 10% to 20%.

We kept the headless checks for scale identity, nested edits and alignment
and the browser checks for rendered positions and picking. We dropped separate
Canvas draw-call assertions and the remaining combinations of renderer,
field order, resize and mutation because they repeat those contracts.

Sibling lookup stays local to the composition. Consumers ask the unit for
the encoding scale, leaving scale ownership and guide resolution intact.
Synchronizing independent domains during navigation remains separate work.
