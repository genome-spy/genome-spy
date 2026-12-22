# Core WebGPU integration

This directory adapts GenomeSpy Core's view, mark, scale, selection, and layout
semantics to the retained `@genome-spy/webgpu-renderer` package. It is an
experimental rendering backend, not a second visualization runtime.

Core owns grammar interpretation, dataflow, scale resolution, layout,
occurrence order, facet topology, and interaction semantics. The renderer owns
WebGPU pipelines, buffers, textures, bind groups, picking attachments, and
their retained lifetimes. Code in this directory uses only the renderer's
documented package entry points and does not depend on its WGSL or resource
layouts.

See the [Core rendering architecture](../../../docs/architecture/rendering.md)
for the backend-neutral lifecycle and the
[renderer README](../../../../webgpu-renderer/README.md) for the low-level API.

## Frame flow

1. `WebGpuRenderCoordinator.computeLayout()` produces a completed
   `LayoutResult` after canvas sizing has settled.
2. The coordinator consumes that result once to compile an adapter-owned
   `WebGpuViewRenderingContext` frame plan. The plan retains view-hook order,
   logical marks, occurrence order, immutable layout options, and placement
   ownership; it is replaced by the next completed layout.
3. A visible or picking pass reuses the plan, invokes `onBeforeRender()` once
   per participating view, synchronizes dirty packed data and mark resources,
   and refreshes stable materialized draw geometry without replaying the
   `LayoutResult`. Existing Core scale and parameter notifications advance
   small per-mark revisions so unrelated marks bypass slot scanning.
4. `webGpuMarkData.js` owns collector/topology packing and occurrence ranges.
   Marks carry selected column blocks in packed instance order. Eligible sorted
   ranges retain a binned x index for positions bound to stable fields.
5. `webGpuMarkAdapter.js` translates Core encoders, resolved scales,
   selections, properties, and typed series into a renderer mark definition and
   configuration. The plan caches this shape until packed data or an
   expression-backed series changes; scale, semantic property, scalar,
   and selection leaves stay live. Unsupported behavior fails here with a
   contextual error. Field encodings and directly readable expressions
   produce series from published blocks. Expressions that inspect the entire
   datum use the expression compiler's record reader.
6. The frame plan owns one stable plain draw command per occurrence.
   Before submission, the adapter resolves the guarded live x domain and
   refreshes `firstInstance` and `instanceCount` in place. A frame-local builder
   collects ordered draws and the view-scoped MSAA and opacity structure against
   explicit target metrics. `WebGpuSurface` only attaches retained handles and
   submits the completed frame.

Normal and picking passes share the same frame plan, ranges, placements, and
order. A completed picking frame is reused for pointer reads until layout,
rendering, data, or retained state invalidates it.

## Compositing intent

Core derives renderer-neutral groups from the completed view traversal. A view
with configured local opacity retains its structural group even while its live
opacity is zero or one. The renderer prunes, flattens, or composites that group
from the current value without recompiling layout. Mark alpha therefore stays
independent of ancestor opacity. Nested views produce nested groups, while
picking remains a flat single-sampled draw list.

Four-sample coverage is limited to undecorated `rect` marks. This includes all
plain MCCA rectangles: cytobands, copy-number segments, gene exons, summary
rectangles, legend ramps, and both foreground and missing-value metadata cells.
Points, text, rules, and rectangles with strokes, rounded corners, shadows, or
hatches stay on the direct single-sample path. Maximal compatible view scopes
share one accumulation; explicit sample-facet batches collect repeated logical
views into that same layer.

WebGL continues to consume effective per-mark opacity and receives no
render-group behavior.

## Outline font loading

The WebGPU backend prepares a device-neutral TrueType outline when an initialized
text consumer requests a font family, weight, and style. The outline provides
both layout measurements and glyph geometry. The low-level text mark is created
after the existing readiness wait has populated the outline entry.

`EmbedOptions.fontCatalog` adds application-owned TTF URLs to this resolution
step. Catalog construction validates and indexes metadata but performs no
fetch. Application entries take precedence over the temporary example catalog;
missing explicit variants fail instead of selecting a different face. An
implicit normal 400 request uses the renderer-owned Default Font, while other
implicit variants resolve through exact Lato entries. URL loading and parsing
are deduplicated by the renderer font loader.

The catalog module and Default Font import remain under this dynamically loaded
WebGPU directory. WebGL and Canvas2D backends neither evaluate the catalog nor
request its font resources.

## Raster export

Full PNG and hybrid SVG rasterization reuse the live renderer's device, mark
handles, placement sets, and pipelines through a detached canvas target. Each
target has independent logical dimensions, backing dimensions, and device
pixel ratio; export therefore compiles a fresh layout instead of stretching
the live canvas. Export metrics are passed to the independent frame plan and
never replace the live surface's size or frame state.

Hybrid SVG keeps run discovery, placeholders, cropping, and document order in
the SVG renderer. WebGPU receives one mark predicate per run, clears the
export-sized target transparently, waits for the queue, and embeds the cropped
PNG into the existing placeholder. Asynchronous raster and SVG exports are
serialized because they synchronize shared retained mark configuration.
The deprecated synchronous `exportCanvas()` API is unavailable with WebGPU
because correct canvas readback requires waiting for submitted GPU work; use
`imageExport.raster()` instead.

## Performance invariants

The retained frame path exists to keep ordinary interaction work proportional
to the state that changed. Preserve these invariants when refactoring it:

- A normal or picking paint must not replay `LayoutResult` or reconstruct mark
  occurrences. Only a completed layout replaces the frame plan.
- Stable packed data and expression revisions must preserve mark-configuration
  identity. That identity proves that series references are unchanged, while
  live scale, value, property, scalar, and selection leaves are checked through
  renderer slots and immutable snapshots. Local view opacity is frame group
  state and does not dirty mark resources. Core never names built-in shader
  uniforms.
- Existing scale, parameter, and selection notifications provide per-mark dirty
  revisions. Keep that dependency tracking in Core marks rather than adding a
  parallel graph solely for this adapter.
- X-domain navigation queries stable packed-range indexes without repacking
  series or uploading buffers. Visible and picking passes use the same
  one-viewport query guard.
- Navigation updates scale domains. Closeup transitions and scrolling may also
  replace non-uniform placement geometry. Keep those application semantics out
  of the generic renderer and continue using `PlacementSource` as the boundary.
- Full placement-geometry updates are intentional and have measured as a minor
  interaction cost. Do not replace them with an application-specific common
  offset or another shortcut without new profiling evidence.
- Closure-backed Core rectangles remain transitional inputs to the frame plan,
  but they never cross `WebGpuSurface`. Until their producers expose complete
  geometry revisions, refresh their stable numeric viewport, scissor, culling,
  and generated-placement records in place after `onBeforeRender()`.

The interaction benchmark under `packages/core/scripts/` is the regression
gate for these decisions. In layout-free interaction cases, its structural
counters should continue to report no layout replay or occurrence
reconstruction, and retained-mark checks should stay limited to dirty marks.
See `packages/core/scripts/README.md` for the command and interpretation rules.

## Retained state and lifetime

Core mark identity is the retained resource key. Repeated occurrences and
facets reuse the same renderer mark instead of duplicating pipelines or data.
Compatible changes update series, scale, value, semantic property, scalar, and
selection slots in one batch. Packed-data/config revisions plus scale and
parameter notifications select the marks that need synchronization.
`WebGpuSurface` compiles scale, value, semantic-property, and
scalar leaves into a flat list of direct slot updates when configuration shape
changes. Dirty paints iterate that list without rediscovering configuration
structure; immutable snapshots still detect in-place array changes. Selection
slots retain their separate type-specific synchronization. Changing the
renderer definition recreates the handle.

For field-backed rect, rule, and arrow marks, the adapter can describe all
numeric columns during translation. On the first drawable occurrence,
`webGpuSeries.js` reads the ordered blocks and prepares one packet using the
renderer’s layout. The surface uploads it and keeps only the GPU handle and
input metadata. The collector owns the source columns. The frame holds the
current blocks, and the temporary field arrays and packet can be collected after
upload. Preparation runs locally.

The publication identity changes with the readout, data revision, or placement
topology. Rebuilding an x index alone preserves it. A new publication, field
request, or category indexer triggers another upload. A change in storage width
or sharing can require a new handle. The scale owns category IDs, and the
adapter preserves the widest format used by each mark channel.

If any input needs ordinary translation, the entire mark uses that path. This
includes conditional branches, expressions that read rows, raw CSS colors, and
named inputs. Ordinary marks retain their series arrays for identity checks.
Placement changes can reuse an existing handle without repacking stable mark
data. A change to a shared positional range can require a new handle and a fresh
upload. If preparation fails, the surface releases unused scale handles and
keeps the previous mapping live for other marks.

Draw-command, viewport, scissor, visible-range, and placement
envelope identity remains stable between paints; mutable numeric fields are
refreshed before culling and submission.

Resource lifetime follows Core ownership, not frame participation. Disposing a
mark's owning view releases its renderer handle and generated placement source.
Disposing a renderer-neutral `PlacementSource` releases the backend resource
derived from it. Empty, filtered, clipped, or offscreen frames keep still-owned
resources alive. Finalizing the surface releases everything that remains.

An unexpected device loss is terminal for the current Core instance. The
surface forwards the renderer's `onDeviceLoss` notification through Core's
existing `EmbedOptions.onError` and default message-box path exactly once; it
does not recreate the renderer or fall back to another backend. Intentional
surface finalization suppresses the notification.

Each retained mark supplies the renderer with a diagnostic owner in the form
`<unit-view path> [<Core mark type>]`. GPU resource labels append their role to
that owner, making validation errors and captures traceable to explicit Core
view names or their generated fallbacks. The Core mark type is retained even
when several Core marks share one low-level renderer definition.

## Placement and facets

Repeated ordinary occurrences receive an adapter-owned placement source.
Sample facets and other layout producers may supply an explicit
renderer-neutral `PlacementSource` containing complete topology and normalized
`[x, y, width, height]` rectangles.

Draw-level indices select facet-specific packed ranges and allow Core to omit
zero-area or offscreen occurrences.

Active occurrences never define packed facet topology. Complete placement
membership determines stable dense indices and collector ranges, so filtering,
sorting, closeup, peek, undo, and redo can change presentation without
recreating mark resources.

## Files

| File                            | Responsibility                                                     |
| ------------------------------- | ------------------------------------------------------------------ |
| `index.js`                      | Creates the backend and exposes surface, coordinator, and picking. |
| `webGpuRenderCoordinator.js`    | Settles layout and coordinates visible and picking passes.         |
| `webGpuViewRenderingContext.js` | Compiles and executes the retained Core frame plan.                |
| `webGpuMarkData.js`             | Packs collector topology and resolves occurrence ranges.           |
| `webGpuMarkAdapter.js`          | Translates Core marks and encoders to renderer definitions.        |
| `webGpuFontCatalog.js`          | Resolves lazy exact TTF variants for WebGPU text.                  |
| `webGpuSurface.js`              | Owns the canvas integration and retained renderer handles.         |

Tests are colocated with these modules. Run the focused suite with:

```sh
npx vitest run packages/core/src/rendering/webgpu --reporter=agent
```
