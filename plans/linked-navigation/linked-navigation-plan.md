# Mapping navigation between adjacent scales

Implementation plan for `codex/fractional-navigation`, based on [#850](https://github.com/genome-spy/genome-spy/pull/850).
The connector supplies the correspondence, the plot being manipulated drives
navigation, and one stable reference scale determines initialization, reset
and persistence. Core coordinates the plots. App saves the reference target.
The local demo informs this proposal and remains independent.

## Final disposition

All four implementation milestones are complete. The shipped examples use
horizontal axes. The horizontal concat case remains covered by tests. The
reference scale determines realignment after reconnection. Connector gestures
use the nearer plot. App URL updates use existing domain events.

The verification scope is the committed regression coverage, browser checks,
interactive examples, documentation builds, type checks and release checks.
Discard the remaining proposed test permutations and the standalone manual
integration gate, including delayed tile and level changes during gestures,
physical hardware timing calibration and separate GPU submission profiling.
Those checks are not claimed as completed. The retained tests cover global
rank replacement, disconnected mappings, reference restoration, animation
takeover and narrow rendering windows. The local demo stays outside the PR.

## User contract

Pan or zoom either plot. Independently scaled plots follow through the ordered
correspondences drawn between them. The gesture stays under the pointer. The
other plots can ease toward their targets. A delayed raster can leave blank
space, but arriving cells must never push a viewport around.

This connector sits between a locus track above and a triangular index plot
below, inside a `vconcat` with independent x scales.

```json
{
  "data": { "name": "variantIndex" },
  "mark": { "type": "link", "linkShape": "diagonal" },
  "encoding": {
    "x": { "chrom": "chrom", "pos": "pos", "scale": { "neighbor": "above" } },
    "x2": { "field": "index", "scale": { "neighbor": "below" } },
    "y": { "value": 1 },
    "y2": { "value": 0 }
  },
  "mapNavigation": true
}
```

- Omission leaves existing independent navigation and ordinary connectors
  unchanged. Infer x/x2 from a direct `vconcat` child and y/y2 from a direct
  `hconcat` child. Both endpoints borrow opposite neighbors. Either order is
  valid. A neighboring layer or nested concat can expose a shared resolution.
- Only a direct **unit** child can declare the property. Reject a root, generic
  wrapping concat, annotation, layer container or unit inside a layer, even
  though ordinary neighbor lookup can climb through layers. Check the actual
  parent and membership in the authored child list after composition expands.
  No import-site override. Validate dynamically supplied units too.
- Require explicit, unconditional data positions, two distinct zoomable
  resolutions and an ordered unpartitioned table. Start with Cartesian
  connectors that already support both endpoints (link, rule, arrow) and
  linear quantitative, locus and index scales. No scale names required.
  Check the effective scale types. A secondary channel needs no `type`.
- The expanded form below is the proposed meaning of `true`. Offer `linear`
  or `monotone` interpolation. `transition: false` follows immediately.
  A scalar half-life applies to both components. A pair supplies separate
  values. Require positive finite milliseconds. Use a dedicated type so parameter
  transitions keep their current shape.

```json
{
  "mapNavigation": {
    "interpolate": "monotone",
    "transition": { "type": "lerp", "halfLife": { "center": 28, "span": 83 } }
  }
}
```

These defaults approximate the demo's 40 and 120 ms exponential time constants
after conversion to half-lives. The additional stable-pan setting stays in the
experiment. Defer categorical viewports, grouped gaps, piecewise or non-linear
scale domains, faceted connectors, many-to-one alignments, inversions and
non-monotone synteny. Preserve all those uses of ordinary unlinked marks.

## Relationship to scale resolution

`mapNavigation` translates a viewport between coordinate systems using the
connector's data. For example, a genomic interval maps to a fractional range
of variant ranks. Each plot retains its own domain.

Two plots showing the same genomic interval at different widths need no
correspondence table. Today a shared positional scale can serve both via
its unit range. With pixel ranges, `resolve.scale: "shared"` could still
denote one logical resolution owning the domain and configuration, with a
physical scale instance per placement. Independent scales in the same
coordinate system could eventually share just the viewport through a
separate `resolve.navigation` policy. Both decisions belong to future work.

Key the mapping by logical `ScaleResolution` identity. Convert input to domain
coordinates at the hit plot and propagate domain intervals throughout.
Only input handling and rendering need the local range. Resizing a plot or
replacing a physical scale instance must leave the mapping, reference and
navigation targets intact. Preserve existing neighbor alignment rules.

## Mapping and data lifetime

**One source of correspondence.** The connector's complete transformed input
defines its mapping. A data filter changes that mapping. Hide links through
presentation to retain it. No separate `anchors`, implicit second data source,
global scale references or reconstruction from raster cells. A window of
visible links cannot determine where a pan outside it should go.

1. Reuse `view/neighborScale.js` bindings after view-level scale attachment.
   Keep [#850](https://github.com/genome-spy/genome-spy/pull/850)'s exclusion of
   borrowed endpoints from domain and guide inference. Neither the connector
   nor navigation takes over the neighbors' data domains.
2. Build from the accepted columnar readout once encoders are ready
   (`data/columnarViewBinding.js`, `data/flowInit.js`, paths relative to
   `packages/core/src`). Use both effective data accessors and the same
   within-band placement as rendering. `view/flowBuilder.js` already inserts
   `linearizeGenomicCoordinate` by endpoint resolution. Read the resulting
   columns. Never linearize twice or assume one assembly. For index and
   locus inputs use `floor(value) + 0.5`, matching `scales/bandMapping.js`
   and the default encoder placement. Thus 2.1 and 2.8 are a tie on an
   index scale. Require centered bands, default padding and alignment, and
   no positional offsets on the linked axis.
3. Validate finite, strictly increasing values in both columns in input order.
   Report the connector, pair of channels and first offending rows. Never sort
   one side, discard ties or use jitter. The two variants at 105 in
   `examples/docs/grammar/composition/concat/variant-columns.json` must keep
   rendering as today and fail clearly if opted in without resolving the tie.
   Use a separate fixture for linked navigation.
4. Map corresponding outer **navigation extents** to each other. Use finite
   ordered bounds independent of the loaded tile. Include matching endpoint
   pairs once. Reject contradictory or out-of-range knots. For a dense index
   with global ranks 0 through N−1, the bounds are [0, N). For a quantitative
   pair, use actual scale bounds, without band offsets. Do not extrapolate
   past the calibrated extent. Require a finite extent or an unambiguous
   complete rank extent. An unbounded dense index, as in the demo, needs
   the latter as its linked navigation limit. Check agreement across incident
   edges. Interpolate through chromosome gaps and document this limitation.
5. Fit top to bottom or left to right, regardless of which channel is primary.
   Precompute monotone cubic Hermite slopes in O(n) per revision, use binary
   search for each edge and invert the same segment with bounded bisection.
   Linear mode uses the same knots. Test swapped channels, exact knots,
   monotonicity, gaps, full extents and fractional round trips near large
   genomic offsets. Use double precision. Reuse packed input where safe,
   avoid row objects and measure memory including slopes and renderer buffers.

The connector needs a complete index for the current resolution level.
An eager file, named dataset or complete transformed publication can supply it.
Exclude viewport-windowed inputs to the mapping, including window-dependent
side data. Avoid domain-driven feedback through the connector. Use complete
replacements with global ranks at each level. The host can choose a new level
with hysteresis and load matrix tiles independently.
Neither level selection nor LD calculation belongs in this feature.

A tile at the same level carries the first **global** rank as its row and
column origin. Moving the tile causes **zero navigation commands** and no
rebuild of the mapping. When ranks change, the host must clear or replace
old-level cells in the same update as the new index and discard stale tile
responses. Test a new index arriving before its scores and a late old tile.

For a new complete table or an extent-only revision, preserve the raw target
in reference coordinates. Before retiring the old mapping, project any moving
windows back through their old paths. Install new rows, lookup, extents and
draw ranges together. Reproject the windows, then continue remaining motion.
For a settled group derive every target directly from the preserved interval.
Realign from the reference and cancel superseded work. Only a change to the reference
bounds can constrain the preserved interval. Use the existing dataflow
revision and disposal rules for superseded or failed loads.

## Coordination and state ownership

Each opted-in connector contributes one undirected edge between two
`ScaleResolution` identities. Keep a per-visualization forest, with a single
authority for each connected component. Shared resolutions are one vertex.
Reject self-links, parallel edges and cycles before activation. A unique path
defines each mapping. Leave unrelated components alone.

**Reference.** Choose once per component topology for initialization, reset,
rebasing and persistence. Rank explicitly named resolutions first, then
implicitly named ones, then unnamed ones. Break ties by the first occurrence
of the participating plot in authored traversal order, counting a shared
resolution once and ignoring connector references, chrome, visibility and
load order. Use the same rule for two or ten plots. Preserve the provenance
of implicit names at `view/viewUtils.js#setImplicitScaleNames`. Avoid inferring
it from a suffix. There is no reference override or locus preference.
In LD, name the stable genomic scale and leave the changing rank scale unnamed.
Naming both makes their authored order significant.

**Driver.** The last directly manipulated scale drives until superseded.
A user can grab a moving follower at its displayed position. Cancel its
previous motion immediately and derive all new targets from there. Keep
the reference unchanged. Direct navigation via search or the embedding API
has the same authority as a gesture. Use ordered commands, never a race
between notifications. An event targeting more than one node of the same
component should select one driver once, using the hit plot then reference
order to break ties. On a mapped connector, the nearer plot drives
the gesture. Choose it at pointer-down and keep it for the entire drag.

**Bounds.** Fit a direct request to its driver's calibrated extent before
mapping, including initialization, reset, restore and API calls. Keep the span
where possible, with a one-unit minimum for index and locus, and slide the
interval inside the bounds. Use the full extent for an oversized request.
The interaction controller already limits gestures, but `zoomTo()` skips
clipping and `zoom.extent: "unbounded"` supplies no finite limit. Expose the
effective linked bounds through the controller for both gestures and zoom
level. Never derive them from a partial tile. Leave unlinked behavior intact.

**Propagation.** Map both edges along each path in one traversal. Keep the
raw projection distinct from the locally fitted target and the displayed
window. Pass the raw projection downstream, including through the reference.
For A → B → C, B's one-column minimum or animated display must never be C's
input. When B drives, both A and C follow in the same frame. Use the incoming
edge's transition at each destination. Smooth center and log span separately,
using elapsed time and a span-relative settling tolerance. Fit each frame
to the extent because center and span can settle at different rates.
Snap exactly on convergence, initial alignment, reset, restore or disabled
transitions. Respect reduced motion. Reuse `utils/animator.js` and extract
its scalar lerp calculation if needed. Avoid separate animation clocks.

**Integration.** Keep `scales/domainRuntime.js` and `domainLifecycle.js` as
owners of display, reset history and transition cancellation. Feed the
coordinator normalized navigation intent at the common
`scaleInteractionController.js` / `scaleResolution.js` command boundary.
Route derived writes through the existing runtime with internal provenance
that survives queuing. Data revisions, rebases, projection of followers and
animation frames are never new gestures. Avoid reciprocal public listeners,
a synchronous boolean guard or domain equality as a proxy for origin.
Use the shared runtime to settle updates before notifications and paint.
Do not pass internal half-open intervals through inclusive `zoomTo()` again.

Support fixed and data-derived domains. Data and membership can update reset
and extent metadata without taking control after initialization. Revalidate
an explicit configuration change and realign from the reference on success.
Reject competing selection or reactive domain writers when binding a linked
scale. Treat an external imperative domain set as direct input at the runtime
boundary. Keep internal scale updates on their existing non-recursive path.

For an animated API command, retain its final target for persistence. Drive
followers from the driver's actual transition frames without adding another
ease to those frames. Superseding input cancels the old transition. Preserve
the API's completion and immediate-render behavior. Reserve the component's
extra state for mapping, targets and smoothing, with no second writable scale.
Keep ordinary unlinked interactions on the current path. Do not depend on
public API changes proposed in [#853](https://github.com/genome-spy/genome-spy/issues/853).

**Readiness.** Bind structure at neighbor resolution and check capabilities
after initialization. Choose the reference from the declared graph even
while an edge is unavailable. Propagate only along ready paths.

- No publication yet means pending. An accepted empty or single-row table
  completes loading but suspends the edge. For invalid values, report a
  data error on the owning view. Before dropping a usable map, preserve
  the raw reference target. Invalidate its draw range and stop motion
  across the missing edge. Never use a stale map for new rows.
- If B–C is unavailable, A–B still works and C can navigate locally. Apply
  each command to the reachable plots. On reconnection align from the
  reference target, even if a disconnected follower moved more recently.
- A hidden connector still supplies data. Make it a required producer
  while retaining ordinary rendering visibility checks. Verify hidden
  startup and re-show through `genomeSpy/viewDataInit.js`.

**Lifetime.** Preserve neighbor preflight in `view/containerMutationHelper.js`.
Validate proposed edges against the surviving graph and discard provisional
registrations on failure. Allow edits within shared-scale target containers
that retain identity and alignment. Invalidate affected topology only after a
successful edit. On merge, align from the winning reference's current target.
On split, retain current locations and choose references for the new groups.
Removing the connector, destroying a resolution or finalizing the embed must
release subscriptions, mappings and queued animation work without disposing a
shared scale. Revisit [#800](https://github.com/genome-spy/genome-spy/issues/800)
if the shared ownership model changes.

## App bookmarks, URLs and reset

- Save the reference's **locally fitted target** in `scaleDomains`, even when
  another plot drives. Use the raw projection for propagation and rebasing
  only. For example, an index projection of [10.2, 10.4) must expand to one
  column before inclusive conversion or it would serialize backwards. Restore
  guarantees the saved reference at wire precision. Local fitting can change
  the other windows on reload. Choose a stable, sufficiently precise reference.
  An entirely unnamed group gets no bookmark key. Keep all named handles
  available through the embed API.
- Give App a narrow Core query for reference identity, target and reset
  comparison. Use ordinary reference domain events for debounced URL updates.
  Share this policy across `packages/app/src/bookmark/scaleDomainUtils.js`,
  `bookmarkState.js`
  and `app.js` URL collection **and subscriptions**. A bookmark includes the
  zoomable reference. A URL omits it when its target equals reset. The current
  displayed `isZoomed()` and `getComplexDomain()` alone do not suffice during
  damping. Refresh subscriptions on topology changes. Retain the current
  exclusions for unlinked scales.
- Preserve the existing wire format and endpoint conventions. Factor the
  conversion of a supplied internal target out of `getComplexDomain()`.
  For a locus, save the covered bases as today, accepting the existing
  sub-base rounding. Test fractional index edges and one-base views. Do not
  bundle the breaking interval migration in [#620](https://github.com/genome-spy/genome-spy/issues/620).
- In `bookmark/bookmark.js`, replay actions and visibility as today, then
  group saved commands before applying them. Prefer a saved reference.
  For older entries with only follower keys, use the first known follower
  in the saved object and project to the reference when reachable.
  Preserve unknown-key diagnostics. Reset once from the reference reset
  domain, even during motion. Keep existing behavior for unlinked scales.
- Restore without damping or intermediate URL writes. Complete once the
  chosen scale has accepted its command. Never block App on a missing edge.
  Bookmarks and URLs describe the reference's target while disconnected.
  Local follower commands expire when the connector returns.

## Rendering and scale

The [LD recipe](https://github.com/genome-spy/genomespy-dataset-recipes/pull/6)
under [#836](https://github.com/genome-spy/genome-spy/issues/836) motivated this
design. A temporary Chromium WebGL experiment used chromosome-wide ordered
indices at the recipe's selected resolutions. APOE showed 74 variants out of
106,769 and SORT1 showed 136 out of 245,610. Restricting the draw to 79–81
and 142–143 instances respectively preserved the comparison images. These
are prototype observations. Benchmark production behavior separately.
A one-viewport pan with a 350 ms delayed tile preserved both domains.
The original recipe still depends on other PRs. Use self-contained examples
in the repo, without bundling reference data or requiring those PRs.

`view/flowBuilder.js` skips the single-scale x index for mixed endpoints.
Keep that safeguard. Use the validated mapping's ordering to binary-search
both **displayed** windows and take a conservative enclosing row interval,
including rows between disjoint endpoint ranges and suitable visual padding.
A link may cross the plot with both ends outside. Check both orientations,
clip and stroke bounds, curved geometry, reversed ranges and empty slices.
Only narrow if row order, geometry, offsets and clipping prove it safe.
Fall back to the ordinary full draw otherwise. Never filter the dataflow or
rebuild buffers for a pan. Keep global record IDs and original draw order.

Keep the range calculation independent of navigation state. Renderers need
only an optional row interval. Apply it to live WebGL drawing and picking
(`rendering/webgl/marks/webGlMark.js`), WebGPU instance ranges
(`rendering/webgpu/webGpuViewRenderingContext.js`) and Canvas/SVG immediate
row iteration (`rendering/immediate/markData.js`). Account for multi-vertex
or reordered marks before converting row offsets. Use renderer APIs only.
Verify that unoptimized fallbacks produce the same output, including exports
and selection passes. Keep temporary diagnostics out of production.

## Delivery and verification

One coherent feature branch. Each milestone includes its regression tests.
The feature remains opt-in.

1. **Bind a direct pair and map its coordinates.** Add `mapNavigation` to
   the linear concat child unions in `packages/core/src/spec/view.d.ts`,
   `coreSchemaRoot.d.ts` and `packages/app/src/spec/view.d.ts`. Preserve
   all other unions. Use distinct names for Core and App aliases. Verify
   both generated schemas, TypeScript fixtures and runtime diagnostics,
   including a nested direct unit and invalid layer children. Wire the
   accepted readout to an immediate two-way pair. Test both orientations,
   ties after flooring and interpolation. Check that the same B:10 input
   yields 110 and 310 in two assemblies before band placement. Add
   specification JSDoc and the Core changeset. No migration.
   Tentative commit `feat(core): map navigation through ordered connector data`.
2. **Coordinate complete groups.** Add propagation, damping, takeover,
   readiness, dynamic rebasing and cleanup at the runtime boundaries above.
   Exercise A–B–C in every direction, branching through a shared resolution,
   unequal spans and half-lives, cycles, nested mutation and disposal.
   Test out-of-range API requests, extent-only changes, competing writers,
   animated API interruption and a pending → empty → usable link with an
   intervening reset. Resize an aligned group during motion and verify that
   the same domain targets are reached. Use controlled frame times.
   Document interaction and loading dependencies in Core architecture notes.
   Tentative commit `feat(core): coordinate linked scale targets and transitions`.
3. **Bound rendering work.** Implement conservative ranges and check parity
   against unrestricted drawing. Test the crossing-link case, vertical links,
   resized plots, picking stable IDs, SVG and raster output. In Chromium
   verify that a narrow window over a large sorted dataset submits work
   proportional to the candidate range on supported paths. Record retained
   memory and the range fallback rules in the implementation notes.
   Tentative commit `perf(core): restrict linked connector draws to visible ranges`.
4. **Persist and demonstrate.** Integrate App bookmark and URL behavior.
   Test zero, one and several authored names, implicit names, competing old
   entries, capture during motion, a sub-column reference projection, reset
   and restore while disconnected. Add a small synthetic LD example and a horizontal
   non-genomic example under
   `examples/docs/grammar/composition/concat`. Document defaults, explicit
   stable reference naming, interpolation limits, and full-index requirements.
   Include App release impact in the changeset. Existing specs and stored
   bookmark structures need no migration.
   Tentative commit `feat(app): persist linked navigation through its reference scale`.

**Integration gate.** Exercise the real path from spec to columnar data,
interaction, rendering and bookmark reload. Reproduce the dynamic demo with
10,000 synthetic variants, four levels, a dense cluster and a gap. Drag from
both panels past a loaded boundary with a two-second delay and 10% margins,
reverse direction, change levels during damping and replace a tile while
holding the pointer still. A same-level load must leave both windows unchanged.
Hide the links and repeat. Capture a bookmark while the matrix drives.
Restore from a different starting resolution and verify the same genomic
target within saved coordinate precision. Check for feedback and lag.
Retain existing neighbor, zoom, ordinary parallel coordinates and triangular
raster behavior. Run focused headless suites, renderer browser checks, schema
and docs builds, workspace types, lint and release checks appropriate to the
final diff. No changes to the live demo are required by this plan.

### Rendering implementation notes

Only clipped, constant-width straight and diagonal links with default offsets
use the range hint. Other geometry, clamping, reversed scales, sample facets
and incompatible row counts fall back to unrestricted drawing. SVG indexes
the same cached facet array as Canvas. The first export can still materialize
every row. The WebGL and WebGPU paths retain complete instance buffers.

For N correspondences, the two ordered columns and two bounded knot columns
retain 32N + 32 bytes of typed array storage. Cubic tangents add at most
8N + 16 bytes, for about 391 KiB at 10,000 rows, excluding the existing
readout, renderer buffers and object overhead. The browser test zooms to ten
units out of 10,000 and checks the picked record and SVG output on all three
interactive backends.

## Alternatives, removal and decisions to validate

[Vega-Lite scale binding](https://vega.github.io/vega-lite/docs/bind.html)
coordinates shared domains. Here the two domains remain independent.
[D3's invertible linear scales](https://d3js.org/d3-scale/linear) inform the
linear option. [Monotone Hermite interpolation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.PchipInterpolator.html)
provides the smooth alternative without overshoot. Use the mathematical
methods and existing GenomeSpy utilities, with no external code copied.
A concat-wide address system would duplicate sibling resolution. Reciprocal
domain expressions obscure control of feedback. A separate anchor dataset
would duplicate accessors and complicate automatic assembly conversion.
The host prototype remains useful for policies outside this scope.

Keep mapping and coordination local to the new feature. Removing it should
delete the optional child property, the coordinator with its lifecycle hooks,
the renderer range hint and the App reference policy. Ordinary neighbors,
scale ownership, columnar publication and parameter transitions must still
work unchanged. No general navigation framework, new public event protocol,
matrix transform or GPU dependency.

Confirm during implementation that a complete dense rank index can update
linked bounds without introducing a second domain owner, and that hidden
connectors can retain their readouts economically. Validate the default
timings on physical hardware and decide which uncommon mark geometries need
full-draw fallback. If full-index memory proves excessive, measure before
considering another data contract. Keep ambiguous correspondences out of v1.
