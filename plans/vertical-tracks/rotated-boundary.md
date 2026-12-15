# Rotated view boundary

## Final review

Completed the right-side and WebGPU milestones, including the later work on
repeated placements and hybrid SVG. Browser tests cover competing gestures,
touch navigation, opacity, clipping, picking and export. The hg38 imports
have unique scopes, and the App reported no addressing warnings.

Discarded separate bookmark round-trip and chromosome-gap exercises, a shader
benchmark and automatic correction of arbitrary authored axis titles from this
change. No new bookmark format, gap semantics or performance guarantee is
part of the feature. Explicit guide text turns with the plot. The investigation
below records the earlier design stages and their limitations.

## Outcome

All transposed imports use the same boundary. The import rewrite and factory
switch are gone. The child keeps its horizontal grammar, including expressions
and local input. The wrapper connects local x to host y and maps events back
into the child. New import-site controls use physical coordinates. The
[import documentation](../../docs/grammar/import.md) describes the supported
views, scale defaults and brush precedence.

Canvas2D, WebGL and WebGPU draw and pick in the rotated frame. Hybrid SVG
exports split raster runs at frame boundaries, crop in canvas coordinates and
compensate for the enclosing SVG transform when placing the image. WebGPU
placement sets stay local to each draw. Core supplies the physical frame for
each occurrence, so the standalone renderer needs no track-specific logic.

## Investigation history

The following notes describe intermediate prototypes and their limitations.

Compare a local Cartesian frame with the import rewrite at 10ad240c1. Keep the
ordinary imports and public grammar unchanged. Reuse the comparison examples. Use a
private factory option for this investigation. Like the surrounding tracks
in the [original comparison](vertical-tracks-plan.md), a side plot has one
aligned dimension. The experiment keeps a horizontal child intact and places it
in a physical wrapper.

## Initial SVG milestone

- [x] Create a container at the import site before surround validation. Arrange
      its child with local width equal to physical height and local height equal
      to physical width. Use the child's own parameter scope, mark
      configuration, endpoint inference and step sizing. Place controller
      declarations on the physical host. Test a read of width, height and
      domain('x') and preserve a distinct perpendicular scale.
- [x] Connect local x to host y during registration and lookup in
      view/resolutionPlanner.js and view/view.js. Retain the same
      ScaleResolution and disposal path. Check axis length with differently
      sized dimensions, domain changes and surround alignment. Keep y local.
      Reject incompatible local x ownership. Do not copy domains or rewrite
      expression strings.
- [x] Apply a single transform to the SVG group at the wrapper. Check local
      clipping, point/label offsets, direct bars and secondary endpoints, RefSeq
      and the shared histogram template. Compare with the source before
      rotation. Run the existing static prototype suite as a control.
- [x] Record integration costs and a decision. Audit guide and interaction
      ownership, picking, Canvas, WebGL, WebGPU and export rather than claiming
      support outside the SVG experiment. Check removal cost in shared code.

The initial milestone targets unit and layered imports into a left margin. Full guide
placement, dynamic import overrides, scrolling, nested coordinate systems, GPU
drawing, interactive input routing and public documentation are outside the
initial milestone. No release or migration. A shared physical resolution must not
acquire local navigation semantics. Stop if preserving authored expressions
requires another grammar walk. Tentative commit
`chore(core): probe a rotated view boundary in headless SVG`.

Review additions. Exercise a 240 × 700 SVG with a far-end mark beyond the
physical canvas width. Check culling and local clip extents, preserve x/x2
member channels when registering against y, keep direct positions local, and
verify axis length again after resizing.

## Evidence and decision

The [headless tests](../../packages/core/src/view/rotatedView.test.js) and
[browser tests](../../packages/core/tests/rotatedView.playwright.js) originally
selected the boundary through a private factory option.

The wrapper measures the horizontal child to obtain thickness. The child gets a
local rectangle at the origin and a clip computed from the intersection with the
physical plot. For a wrapper at (left, top) with height H, local screen
coordinates (u, v) become (left + v, top + H − u). SVG applies that map once. A
point at u = 630 survives culling on a 240 × 700 canvas.

- Local x and matrix y have object identity. The expression
  `span(domain('x')) * height / width` evaluated to 10 × 40 / 700, then 5 × 40 /
  500 after zoom and resize. Inserting a track extended the host domain to 30.
  Removing it restored the previous domain.
- The published RefSeq pipeline with two inline records produced three 23-pixel
  lanes, four exons, two scored labels and opposed strand arrows. Zooming out
  hid the arrows. The exon x-index eligibility check returned the matrix y
  resolution. Actual GPU submission savings remain unmeasured.
- The shared histogram template retained both brush fields. Counts matched the
  asymmetric fixture and the side bars reached the right edge.
- A direct bar at 0.25 occupied the rightmost quarter. An inherited second
  endpoint at 0.8 landed at 0.2. Configured text angle and offset and unclamped
  range alignment survived without inspecting mark properties.

## Navigation and WebGL results

The grid stops navigation at the wrapper. Its physical y resolution is the
only zoom target. Pointer visits continue into the child while the host
controllers receive canvas coordinates. A wheel event a quarter of the way
down a 700-pixel track kept 7.5 fixed as the domain narrowed from [0, 10] to
[3.75, 8.75]. The perpendicular scale stayed independent.

WebGL keeps geometry, rule clipping and scale lengths local. The viewport and
scissor move into the physical frame and the common shader rotates the final
vertex position for both drawing and picking. Point sprites need one extra
angle correction because their texture coordinates stay screen-aligned. The
browser test checks a translated track, picked datum, clipped line and arrow
direction in a 2× raster export.

Manual checks with the switch enabled produced these results.

- RefSeq picking and hover both returned TP53. Shift-drag created a physical y
  interval. Wheel zoom halved the genomic span and drag panned it.
- The synteny center and four tracks reported chr9:55,313,029 together and
  cleared on exit. Alignment checks compare the local channel with the
  physical resolution.
- The marginal histogram rendered with the side bars growing leftward.

## Guide experiment

A one-child vertical concat inside the wrapper gives the original track a
normal grid to generate axes and grid lines. The wrapper reserves the rotated
guide extents as padding. This keeps guide space out of the rectangle used
for wheel anchors, rulers and brushing. Each descendant now gets its own
physical bounds. Clipping against the outer canvas lets endpoint text extend
beyond the track when there is space.

A local left axis put the GC title upside down. Prefer the local right axis
for y when the author omits orient. Its title turns upright above the plot.
The grid supplies a 90° label angle to cancel the group rotation. Explicit
orientations still turn with the track. The side histogram retains its
90-pixel plot, with zero at the right and counts increasing leftward.

The examples used axisY to suppress duplicate genomic axes. Inside a rotated
track the genomic channel is x. The gene-detail and synteny examples now use
axisLocus, which also works in the static prototype. No track source changed.

The local grid initially inherited the surrounding controllers a second time.
The first fix skipped local controllers. With guides visible, the scatterplot and side
histogram reported the same y value (18.64), and a drag in the scatterplot
updated both brush fields. Picking TP53, selecting an interval, zooming and
panning worked again. All five synteny surfaces agreed on chr9:138,004,039.

## Local brushes and rulers

The grid now stops controller inheritance at the rotation boundary. The
imported track owns its own controllers. The physical wrapper still handles
parameters from the host. This restriction applies only to controller setup.
Expressions and filters still see outer parameters.

Keep pointer capture, drag distances, hit testing and resize cursors in canvas
coordinates. The ruler and interval controllers share two conversions in
`scaleProjection.js`. Local x uses the vertical extent measured from the
bottom. Local y uses the horizontal extent measured from the right. Brush hit
testing maps the domain corners back into canvas coordinates. Generated
overlays use the same local placement as marks.

The [browser test](../../packages/core/tests/rotatedView.playwright.js) uses
a translated 120 × 400 plot with x in [0, 100] and y in [0, 60]. At (30, 100)
within the plot, the local ruler returned (75, 45) and the physical ruler
returned y = 75. Dragging to (90, 300) selected x = [25, 75], y = [15, 45].
Moving the left edge changed only the upper y bound. Translating the box
changed both axes. Moving to the adjacent plot cleared only the local ruler.

A manual WebGL check replaced the host brush with an x-only brush inside
the RefSeq template and kept the host ruler. The local x and physical y
rulers agreed at chr17:7,707,121. Shift-drag selected a 34,722-base interval.
Wheel zoom halved the shared span and preserved the selected bounds. Both
rulers still agreed at chr17:7,642,305. The template change was in memory.

## Risks identified during the prototype

Keep the boundary as the leading experiment for authored track logic.
Its main advantage is that expressions, lane sizing and transforms keep their
original meanings. The cost moves into several shared systems. Deleting the
wrapper also requires removing hooks in view creation, scale registration and
lookup, measurement, navigation, alignment, drawing and picking.

1. **Input ownership.** Local and physical rulers coexist. Two brushes
   competing for the same gesture, touch interaction inside the rotated
   track and brush behavior across chromosome gaps need separate checks.
   Explicit left-axis titles can still turn upside down.
2. **Other renderers.** Canvas2D resets transforms for offscreen opacity groups.
   Check hybrid SVG raster runs, moving clips and the common WebGL shader
   cost before proposing a permanent contract.
3. **Ownership.** Check bookmarks, imported parameter overrides, inherited
   configuration, lazy readiness and discarded subtrees. The probe rejects
   explicit root x scales and assumes a single rotated unit or layer with
   guides. Nested rotation and scrolling remain untested.

## Right-side defaults and WebGPU milestones

1. `chore(core): default right-side quantitative signals to outward growth`.
   Pass the right surround placement through the implicit concat into the
   rotated plot. In scale default resolution, reverse only an otherwise
   unconfigured local quantitative y direction. Honor authored reverse and
   range. Preserve lane ordering, the aligned scale, plain concat and bottom
   plots. Check one template in both margins and an override in SVG.
2. `feat(webgpu-renderer): support quarter turns on draw commands`.
   Following the existing WebGL trial and the normal SVG group rotation
   convention, rotate completed geometry in a generic draw frame. Use a
   physical viewport and scissor in logical canvas pixels. A CCW turn maps
   local (u,v) to (left + v, bottom - u). Local extents exchange dimensions.
   Keep scale ranges, visible ranges and offsets local. Reuse a retained
   mark with compatible local ranges. Reject unsupported placement combinations
   explicitly. Verify an asymmetric mark, clipping, picking, opacity and
   detached export, including ordinary draws. Document the independent API
   and demonstrate it with a standalone story. No Core types or imports.
3. `chore(core): submit rotated tracks through WebGPU draw frames`.
   In webGpuViewRenderingContext.js map viewport, directional clipping and
   scope bounds at submission. Preserve local owner ranges and visible
   bounds. Validate with the Core browser test and live histogram and RefSeq
   tracks. Check the same picking and export paths, including a translated
   track. Defer repeated placements and hybrid SVG rotation. No public Core
   grammar change. Removal should touch only adapter frame conversion and
   the generic renderer draw contract, leaving scale and mark definitions
   independent. Avoid a general transform API or per-mark encoding rewrites.

## WebGPU investigation results

The renderer accepts a per-draw counterclockwise quarter turn. Its standalone
orientation scene reuses one retained mark in two viewports. Core owns the
choice of orientation, conversion to canvas rectangles and side-dependent
scale defaults. The renderer knows nothing about tracks, channels or sides.

With the internal switch enabled, the same histogram template grew outward
on both sides and highlighted the same brushed bins. The RefSeq example
picked TP53, published a y interval and responded to pan and zoom. The
external NCBI tooltip request failed CORS. In the synteny example the ruler
reported the same locus across the plot and aligned tracks and cleared on exit.
The Core browser test covers translated, clipped geometry, opacity, picking
and double-resolution PNG export on WebGL and WebGPU.
