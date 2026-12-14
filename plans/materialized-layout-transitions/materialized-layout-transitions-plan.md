# Materialized layout transitions

Prove that a shared presentation path can animate the App metadata sidebar and
data pane when a nested column changes visibility. Start at 0199b449b. The
previous reorder-only commit e66e1619a remains a fallback. The auto-height
prototype stays in its original worktree with a separate reference patch.

## Ownership

Layout performs its usual complete arrangement and publishes the completed
result. Immediately before arrangement, sample the previous result's displayed
view bounds and explicit mark clips. After settling, match by view or mark
identity and occurrence order when the number of occurrences agrees. In the
metadata case the sample facet sequence is stable. Preserve the target paint
order and leave allocating sizes and scale state with Core and App.

Wrap changed destination rectangles in existing numeric presentation sources at
the ordered replay boundary. Interpolate all four components in canvas
coordinates with one easing function. Preserve live presentation already
resolved by the destination rectangle, including scroll offsets. Apply explicit
clips separately so renderer-derived viewport clipping can follow moving
geometry. Live draw plans compile against the completed result and reuse the
wrappers. Report the displayed public bounds for affected views, suspend picking
during animation, and keep image exports at the destination.

Start motion from visibility changes or an explicit successful move. Retarget
from the last painted sample, preserve elapsed time across unchanged targets,
and settle on incompatible canvas resizes or with reduced motion. Views appear
and disappear immediately. Texture ownership and arbitrary facet identity
changes remain separate experiments.

The design follows the shared geometry model of CSS View Transitions. Here
surviving marks remain live and replay uses the existing drawing surfaces.
[CSS View Transitions](https://drafts.csswg.org/css-view-transitions-1/#view-transition-pseudos)
· [Completed layout result](../../packages/core/src/view/layout/layoutResult.js)
· [App sidebar layout](../../packages/app/src/sampleView/sampleView.js)

## Proof

Toggle PFI off and on in the metadata-hierarchy example. Track the column,
clinical group, signature group, sidebar, and data pane through the interval.
The data pane's right edge stays anchored. Verify mid-flight reversal, a
reorder, and an animated track inside a clipping viewport. Look for actual
replay issues with repeated App sample draws. Record focused checks and
production size against the merged base before deciding on replacement.

## Prototype results

The PFI toggle produced 15 distinct positions or sizes for each measured
participant on WebGL and WebGPU. The old branch produced intermediate positions
for OS only. On WebGL, the main data pane moved from x=142 to x=131 while its
right edge stayed at x=990. A reverse toggle started from the displayed bounds.

Core integration tests cover nested sizing, direction reversal with no layout
pass between animation frames, and a clipped reorder interrupted while sliding.
Drawing and the public bounds query intersect the animated clip operands. The
scroller regression checks their agreement at the viewport edge and through an
interruption. Reapplying an existing visibility override preserves the running
clock.

One Chromium run of each renderer reported the following CPU render-frame times.
These timings exclude the separate layout phase and GPU execution.

| Fixture                 | Renderer | Frames | 95th percentile CPU |
| ----------------------- | -------- | -----: | ------------------: |
| 3 samples, 5 columns    | WebGL    |     16 |              0.7 ms |
| 3 samples, 5 columns    | WebGPU   |     16 |              1.9 ms |
| 128 samples, 32 columns | WebGL    |     16 |              1.2 ms |
| 128 samples, 32 columns | WebGPU   |     16 |              4.9 ms |

WebGPU logged 28 geometry-driven mark configuration misses in each run. The
larger case logged 62 retained mark synchronization changes. These are replay
costs even though layout and draw plan compilation stay at the publication
boundary. Core and App type checks and all 5,365 tests passed.

After independent review, Core JavaScript grew by 217 net non-comment lines over
0199b449b, with 241 added and 24 deleted. Before the trimming pass the prototype
added 229 net lines. Both counts exclude tests and declarations. The prior
committed reorder and visibility branch adds 230 with the same policy.

The trimming pass eliminated the separate destination snapshot traversal,
duplicate painted animation weight, and separate public bounds interpolation.
Clip operands are recorded during arrangement and reused for public bounds. The
metadata toggle still produced 15 distinct bounds for each measured participant
on WebGL and WebGPU with a stationary right edge. All 5,365 Core and App tests
and both packages' type checks passed after the pass.

The WebGL Hi-C raster uses the same frame bounds as its annotation layers. In
the SELL promoter–enhancer example, the raster baseline followed the current
rectangle on all sampled frames when hiding and showing the H3K4me1 and gene
tracks.

Use the materialized bounds path for stable-canvas motion. Defer changes to
repeated facet pairing until a concrete case needs them. WebGPU geometry-driven
mark configuration still occurs during width animation.

## Auto-height canvas transitions

Extend visibility and reorder motion to canvases with a content-derived height.
Keep the completed layout result as the renderer boundary. The shared canvas
sizing helper should expose the requested content height and accept a minimum
drawable height. Arrange against the requested height and build the draw plan
against the drawable size and its effective DPR. Use the existing sizing helper
in WebGL, WebGPU, and Canvas2D.

When motion is requested or already active, reserve the last painted drawable
height while settling. A growing canvas resizes before the first frame. A
shrinking canvas retains its old height until the motion clock reaches its
destination. Then release the reservation, rebuild for the smaller canvas, and
paint in the same frame. If placement matching produces no motion, drop the
reservation before publishing. Retarget from the last painted rectangles when
visibility reverses.

Permit height changes only when both layouts use content-derived height and the
width and browser DPR are stable. Allow effective DPR to vary with backing pixel
rounding in that case. Host resizes and reduced motion settle immediately.
Exports default to the destination height throughout.

Verify grow, shrink, reversal, and export in the Core canvas lifecycle test.
Repeat the browser probe on all three live renderers and a real fixed-canvas
example. Keep horizontal canvas changes and CSS height interpolation outside
this milestone. Tentative commit
`feat(core): animate auto-height canvas reflow`.

The browser check rendered the moving track at intermediate rows on WebGL,
WebGPU, and Canvas2D. In the 120-to-80 px shrink, SVG and PNG exports used 80 px
while the live canvas stayed at 120 px. A reversal resumed from the painted
position. Reduced motion applied the new size immediately. The fixed-canvas SELL
example kept the Hi-C raster aligned with its annotations. The Core canvas
lifecycle test also covers backing-store rounding and the immediate fallback
when width changes.

Independent review found no blocking regressions. The trimming pass moved
content height into the renderer's existing size record and reused it for export
defaults. The public canvas size still reports width and height.

All 6,007 tests and Core and App type checks passed. The resize diff adds 38 net
non-comment production JavaScript lines over bcaa0a7f1, down from 60.

## Sample pane motion when the displayed cohort changes

The sample pane supplies its shared content and clip rectangles using the live
location manager as a stable identity. Match those two rectangles once at the
completed layout boundary and reuse them for draw commands and public bounds
that reference them. Other placements still match by owner and occurrence.
Bookmark restoration can publish its destination rows at the start of the
motion. Verify both the layout replay and the MCCA bookmark that changes 590
rows to four.

In Chromium with WebGL, the copy ratios, mutations, clips, and selection shared
the same bounds across ten horizontal positions moving into Bookmark 6 and eight
positions moving back to the full cohort. The layout replay test covers the
immediate row replacement and reversal while the clip is still inset.

Record the shared pane before arranging group decorations. The pane scope
follows the draw order, and sample facet batching remains inside it. Group
backgrounds, grids, and strokes use the pane's animated horizontal span and
retain their own vertical bounds. The pane clip remains shared as the number of
group draws changes.

In Chromium, grouping by sample time under patient in the paper example changed
the grid from three draws to six. The grid bounds and clip matched the sample
pane on every measured frame, including after undo.

## Merge review

View routing uses destination geometry during motion. Pause new canvas gestures
until the displayed geometry catches up, while allowing active gestures to
release or cancel. Publish painted bounds to layout subscribers during motion so
external controls reach the final positions. Core lifecycle tests exercise both
contracts during a fixed-size reorder.

This PR covers reflow of surviving views. Enter and exit effects, arbitrary
facet matching, horizontal canvas resize animation, and animation of data-driven
size changes are deferred.
