# Rotated view boundary experiment

Compare a local Cartesian frame with the import rewrite at 10ad240c1. Keep the
existing examples, ordinary imports and public grammar unchanged. Use a
headless-only factory option for this investigation. Like the surrounding tracks
in the [original comparison](vertical-tracks-plan.md), a side plot has one
aligned dimension. The experiment keeps a horizontal child intact and places it
in a physical wrapper.

## One milestone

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

The prototype targets unit and layered imports into a left margin. Full guide
placement, dynamic import overrides, scrolling, nested coordinate systems, GPU
drawing, interactive input routing and public documentation are outside this
experiment. No release or migration. A shared physical resolution must not
acquire local navigation semantics. Stop if preserving authored expressions
requires another grammar walk. Tentative commit
`chore(core): probe a rotated view boundary in headless SVG`.

Review additions. Exercise a 240 × 700 SVG with a far-end mark beyond the
physical canvas width. Check culling and local clip extents, preserve x/x2
member channels when registering against y, keep direct positions local, and
verify axis length again after resizing.

## Evidence and decision

Continue investigating the boundary. Keep this branch experimental. Only the
tests in [rotatedView.test.js](../../packages/core/src/view/rotatedView.test.js)
enable `probeRotation`. A normal browser session still uses the static
prototype, including its known limitations.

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

## What remains

1. **Input and guides.** A temporary call to `getZoomableResolutions` on the
   wrapper returned the same scale in both x and y sets. The physical traversal
   sees the child too. Stop navigation at the wrapper and use (top + H − y, x −
   left) for events routed inside. Check cursor anchors, pan deltas, XY brush
   fields and picking together. Local axes register inside the child, but the
   wrapper does not lay them out. A physical frequency axis needs reversed
   positions relative to local y.
2. **Rendering.** SVG vector output alone is proven. Canvas2D can transform its
   context but resets it for offscreen opacity groups. WebGL has `unitToNdc`,
   yet point sprites also depend on `gl_PointCoord`. Both picking and color
   passes need the transform. WebGPU's public draw contract exposes rectangular
   viewport and scissor bounds. Investigate a shared placement transform before
   adding backend-specific mark logic. Verify hybrid SVG raster runs, moving
   clips and exports separately.
3. **Ownership.** The extra view changes ancestry and addressing. Check
   bookmarks, imported parameter overrides, inherited configuration, lazy
   readiness and discarded subtrees. The probe rejects explicit root x scales
   and assumes one local frame with no nested rotations.
4. **Maintenance.** Removing the wrapper also requires undoing hooks in view
   creation, scale registration and lookup, member length measurement, surround
   validation and SVG. This is a wider dependency surface than the static
   rewrite. Avoid per-mark rules or a general coordinate system API until the
   input and GPU paths establish what needs to be shared.

## Continuation

1. **Physical navigation.** Let the grid treat the wrapper as a single zoom
   target. Its y axis alone handles aligned wheel and drag input. Keep
   Interaction.point in canvas coordinates for host controllers and route
   pointer visits to the child. Test wheel claiming, resolution identity and
   the pointer anchor in a surround. Do not expose local lane zoom.
   Commit `chore(core): isolate rotated track navigation`.
2. **WebGL placement.** Pass the physical viewport from arrangement to the
   WebGL adapter. Keep local dimensions for geometry and change the final
   coordinate mapping for drawing and picking together. Check sprite
   direction, clipping, tooltip hits, shared rulers and real zoom input.
   Exercise the RefSeq and histogram examples with the internal option.
   Commit `chore(core): exercise rotated WebGL tracks and picking`.

Keep the switch internal. No new grammar, migration or release. Check
the original SVG and static suites for regressions. Evaluate the remaining
WebGPU, Canvas2D and axis costs before proceeding beyond these experiments.
