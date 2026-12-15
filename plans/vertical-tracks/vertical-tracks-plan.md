# Reuse horizontal tracks on a vertical axis

## Final disposition for PR #847

- Completed all five boundary milestones below, including placement sets,
  raster picking, hybrid SVG, and Canvas2D. Reviewed the four-sided Hi-C
  example with both row directions. Kept the shared hg38 example in the
  import docs with distinct import scopes and an identity line.
- Kept `transpose` on URL and template imports only. Discarded the static
  rewrite, experimental switch, general view option, and projection changes.
  The independent WebGPU draw API supports all four quarter-turn orientations.
- Rebased on master and resolved the view bounds and raster viewport conflicts.
  The focused layout and rendering suite, browser raster and rotation tests,
  standalone GPU tests, and both package type checks passed after the rebase.
- Discarded nested turns, scrolling tracks, triangle projection support,
  positional indexing changes and expression compiler work from this PR.
  The remaining prototype questions are reconciled in the companion notes.

The [rotated boundary](rotated-boundary.md) now implements `import.transpose`.
The original rewrite described below was removed. See the [completion
milestones](#completion-of-the-rotated-boundary-supersedes-the-rewrite-milestones)
for the implementation and [import documentation](../../docs/grammar/import.md)
for the supported grammar. Retire this plan before merging the branch.

## Historical results of the static rewrite

- The TP53 and synteny examples import the original RefSeq and cytoband files.
  Import-site `axisY` settings hide duplicate guides. The chromosome strip uses
  the same `axisGenome` intervals as the native axis. The tuned RefSeq settings
  live only in the SVG test. TP53 picking, interval brushing and BigWig loading
  worked after rotation. All five synteny ruler positions agreed at chr9
  65,456,440 and cleared on exit.
- The penguin histograms each counted 126 rows initially and 174 after an
  asymmetric drag. Moving to either margin cleared the other ruler. All three
  compositions rendered in WebGL, Canvas2D and the WebGPU comparison runner.
  Canvas2D warned about native text edge fading. SVG tests covered labels,
  strand offsets, separators, exons and semantic zoom.
- Standalone GFF3 loaded with a horizontal scrolling viewport. Surround still
  restricts side viewports. ClinVar loaded 5,344 points and stems. Sashimi
  requires a bound parameter, a screen-dependent domain and link marks. BAM uses
  a vertical concat, scrolling and an expression tied to domain('x'). Leave both
  outside this option.
- Keep `transpose` as a single boolean and document the signed mapping. Right
  placement keeps the baseline on the right. Reversing the host y axis changes
  position order without mirroring strand glyphs. No runtime orientation state,
  template branches or indexing changes were needed.

## Goal

Import one horizontal annotation track above a matrix and beside it. Both uses
should keep working when the author changes the source. In the side track,
genomic positions follow the matrix's y scale. Each track uses its own x scale
for transcript lanes, GC percentage or histogram counts.

Try a static transformation at import time. For example, these two entries in a
surround would load the same source. The left import opts in.

```json
{
  "top": [
    {
      "name": "columns",
      "import": { "url": "docs/examples/genomic-data/cytobands.json" }
    }
  ],
  "left": [
    {
      "name": "rows",
      "import": {
        "url": "docs/examples/genomic-data/cytobands.json",
        "transpose": true
      }
    }
  ]
}
```

[HiGlass](https://docs.higlass.io/view_config.html) places single-axis tracks
around a two-axis center. [Gosling](https://gosling-lang.org/docs/reference/)
distinguishes orientation from linear or circular layout. GenomeSpy already has
[surround](../../docs/grammar/composition/surround.md) for placement. Keep
[triangle projection](../../docs/grammar/projection.md) and future circular
mapping independent of this experiment.

## What the investigation established

- In-memory conversions reproduced the hand-written TP53 browser and paired
  histogram WebGL exports pixel for pixel at the tested sizes after matching
  spacing, guides, data bindings and styles. The original horizontal specs alone
  did not encode those presentation choices.
- The RefSeq shape scale survived unchanged. Rotating the point and negating its
  pixel offset placed the two strand arrows correctly. Text measurement still
  produced the right collision length along the genomic dimension.
- Vertical RefSeq submitted all exon and body vertices after a whole-genome zoom
  where horizontal RefSeq submitted a subset. The gap depended on the initial
  domain. We measured submitted vertices only. Generalizing
  [x indexing](../../packages/core/src/rendering/xIndex/markXIndex.js) is a
  separate, lower-priority task once vertical tracks prove useful.

The implementation uses the existing import boundary. It adds no renderer or
interaction state. The original hand-written vertical fixtures remain local.

## Prototype contract

Use one fixed convention first. A horizontal track above the plot turns a
quarter turn counterclockwise onto its left. In normalized coordinates with y
increasing upwards, `(x, y)` becomes `(1 - y, x)`. This preserves handedness. A
plain exchange of coordinates would reflect the geometry. The parent owns the
genomic direction. Start with increasing y upwards and keep right-side placement
and reversed genomic domains as explicit design questions.

| Authored in the imported track                            | Result in the left track                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------ |
| x and x2                                                  | y and y2 on the aligned scale, preserving endpoints and bands      |
| y and y2                                                  | x and x2 with the perpendicular direction inverted once            |
| Height, including step sizing                             | Width, using the new x scale for the step                          |
| Direct normalized mark positions                          | Apply the same mapping to each endpoint                            |
| Pixel offsets with positive y down                        | `(dx, dy)` becomes `(dy, -dx)` for xOffset and yOffset             |
| Rect minimum dimensions, range padding, directional clamp | Exchange the corresponding axes                                    |
| Track text and point glyphs                               | Subtract 90 degrees from the angle. Preserve text and shape values |
| Generated axes                                            | Generate on the target channel using normal axis layout            |

- Limit the first pass to Cartesian unit and nested layer specs using rect,
  rule, text and point. Move positional keys in encodings, scales, axes and
  resolution policies. Preserve explicit nulls that cancel inherited channels.
  Transform each declaration once, before layer inheritance. Parent encodings,
  host configuration and import-site overrides stay in physical coordinates.
  Swap explicit sizes in both directions. An explicit source width becomes a
  height subject to normal surround validation.
- For a nonnegative histogram, the original zero baseline on the bottom edge
  becomes the right edge. Invert even an implicit local quantitative scale.
  Apply the inversion once at its declaration, including when several layers
  share it. If the parent owns or shares that scale beyond the import, reject
  the case when direction cannot be established locally. Never change the
  parent's scale to accommodate one track. A reversed y lane scale becomes a
  forward x lane scale. Account for discrete defaults in
  [scalePropsResolver.js](../../packages/core/src/scales/scalePropsResolver.js).
  Avoid injecting scale properties into individual encodings when view-level
  scales own them. Leave the aligned scale's domain, assembly and navigation
  with normal resolution. Preserve `axis: null`. Let unspecified axis sides use
  target defaults. In both `encoding.*.axis.orient` and `axes.*.orient`, rotate
  explicit sides counterclockwise (top to left, left to bottom, bottom to right,
  right to top).
- Resolve implicit x dependencies on single-axis lazy sources, genomic
  linearization, scored labels and zoom-dependent opacity. In particular,
  opacity must still follow the locus when x becomes an index scale. Preserve
  fields, sorting, pileup, measured text widths and ordinary formulae.
- Allow a direct pixel offset expression to be negated as a whole. Defer
  rewriting expressions that depend on screen dimensions or scale helpers. Use
  [analyzeExpression](../../packages/core/src/utils/expression.js) at
  grammar-defined expression sites to flag scale helpers and free `width` or
  `height` references without binding to a live view. Preserve data fields such
  as `datum.width` and parameter objects verbatim.
- Fail at the import boundary on unsupported geometry, nested imports,
  coordinate-dependent expressions and track-owned controllers. Include the
  offending declaration in the diagnostic. Exercise ambiguous implicit rule
  endpoints, scaled offsets and directional styles before admitting them.
  Concat, facet, surround, multiscale and projected subtrees are outside the
  first pass. Check for an inherited triangle projection too. Reject the entire
  import when one layer is unsupported.

## Ownership and interaction

[ViewFactory.createOrImportView](../../packages/core/src/view/viewFactory.js)
already loads a URL or clones a named template. Apply the opt-in transformation
to that instance before the existing validator. Otherwise
[SurroundView](../../packages/core/src/view/surroundView.js) rejects an authored
height on a side track. Apply import-site overrides afterwards as today.
Preserve base URLs, import names, scope and
[spec origins](../../packages/core/src/utils/specOrigin.js). Leave omitted or
false options on the existing path. Use the same path for dynamic insertion.

The result is an ordinary Cartesian spec. Existing scale resolution, columnar
binding, placement, picking, exports and disposal retain their responsibilities.
The physical y resolution must be identical to the matrix's y resolution. No
extra domain copies, parameter aliases, renderer transforms or per-frame
orientation state are needed. Removing the experiment should touch only the
import option, its normalization, examples and tests.

Follow [UpSet](../../examples/docs/examples/generic/upsetr-mutations.json).
Declare shared values on the surround, with controllers on participating plots.
Supply the side's y ruler through import-site `params` with `push: "outer"`. The
center can combine independent x and y rulers. A matrix brush retains both
intervals. Each histogram filters records using both original fields before
aggregating its own bins. Keep component names stable in expressions, API
snapshots and bookmarks. A shared y brush across an hconcat of tracks is a
separate case. Partial editing of a two-dimensional brush is out of scope.

## Milestones

### 1. Prove import-time conversion on small tracks

- [x] Add the provisional option to URL and named-template imports in
      [view.d.ts](../../packages/core/src/spec/view.d.ts) and one focused
      normalizer beside the factory. Start with
      [cytobands](../../examples/docs/examples/genomic-data/cytobands.json) and
      [BigWig GC](../../examples/docs/grammar/data/lazy/bigwig-gc-content.json).
      Use a shared source with an explicit thickness for the GC comparison.
- [x] Use a small inline template twice in one surround. Check scale identity,
      independent perpendicular domains, allocated thickness, ranged labels and
      separator rules through headless layout and SVG. Cover a plain y count
      with no scale settings, reversed lanes and an explicit bottom axis. Check
      an ordinary import and a URL import with relative data. Exercise lazy y
      loading in a browser.
- [x] Insert and remove a named template on a live shared scale. Reject a
      conflicting external perpendicular scale, a child of a triangle plot and a
      layer using `domain('x')` or layout `width`. Accept `datum.width`. Verify
      a useful error location, unchanged sibling template and no leaked members
      or subscriptions after rejection.
- [x] Record the experimental convention and restrictions alongside the
      prototype. No existing spec needs migration.

Tentative commit — `feat(core): transpose imported Cartesian tracks`

### 2. Verify reuse with actual tracks and linked interactions

- [x] Use
      [scored RefSeq](../../examples/docs/examples/genomic-data/scored-refSeq-genes.json)
      and build a chromosome strip from
      [axisGenome](../../examples/docs/grammar/data/lazy/axis-genome.json) with
      ticks and ranged names. Compare the strip with the chromosome layers in
      [axisView.js](../../packages/core/src/view/axisView.js). Leave native axis
      generation in place. Match the investigation layout with a 29 px lane
      step, inner and outer padding of 0.58 and 0.45, a 12 px label and arrow
      offset and 8 px scored-label padding in a shared test source. Also test
      the original unchanged to separate orientation from tuning.
- [x] Build a vertical hconcat at hg38 chr17, 7,593,000–7,743,000. Verify lane
      order, exon thickness, strand direction, label filtering, semantic zoom,
      tooltip picking, lazy reloads and a draggable shared y brush. In the
      [synteny example](../../examples/docs/grammar/mark/rule/synteny-hg38-mm10.json)
      put mm10 on x and hg38 on y. Trace one human coordinate across the matrix
      and all four tracks while moving and clearing the pointer.
- [x] Add top and left histograms to the
      [penguin scatterplot](../../examples/docs/grammar/parameters/penguins.json).
      Compute `start` and `end` in `surround.top.transform` (2 mm beak length
      bins) and `surround.left.transform` (1 mm beak depth bins). Import one bar
      template in each side's `views`, supplying separate ruler parameters. Only
      the left import turns. Keep the filter's `fields` keyed to the outer
      brush, with x for length and y for depth. Check counts for an asymmetric
      brush against the selected rows, upright frequency axes, outward bars and
      independent clearing of the guides. Keep only shared sources and
      compositions in the proposed PR under `examples/core/`.
- [x] Verify representative geometry in SVG, Canvas2D, WebGL and WebGPU where
      available. Exercise real input in a browser. Keep behavioral tests for
      distinct risks and use the examples as the prototype walkthrough.

Tentative commit —
`test(core): exercise vertical tracks and linked matrix interactions`

### 3. Decide whether to retain the option

- [x] Probe GFF3 annotations and ClinVar, then sashimi arcs and BAM tracks in
      [the genomic examples](../../examples/docs/examples/genomic-data/). Record
      unsupported viewport, link, expression and composition requirements.
      Distinguish standalone scrolling from surround's existing viewport limits.
- [x] Decide whether `transpose` conveys the signed mapping or a quarter-turn
      name is clearer. Check opposite sides, reversed scales, guide suppression
      and how much shared-source styling the usable examples required.
- [x] Ship only if ordinary tracks can be reused without orientation branches in
      their sources or new behavior in runtime consumers. If the rules grow into
      a second interpretation of the grammar, stop and compare a dedicated track
      operator with explicit primary and perpendicular dimensions.
      Orientation-aware template branches and runtime coordinate virtualization
      remain out of scope.
- [x] If retained, document the supported subset and errors in the import
      reference, regenerate schemas, verify the examples and add a Core minor
      changeset. Otherwise remove the experimental option and its consumers.
      Reconcile and retire this plan before merge.

Tentative commit if retained —
`docs(core): explain vertical track imports and their limits`

## Completion of the rotated boundary (supersedes the rewrite milestones)

The experiments in [rotated-boundary.md](rotated-boundary.md) support keeping
one local Cartesian tree. As in SVG transformed groups, the outer rectangle
owns presentation and the child keeps its authored coordinates. The static
rewrite cannot preserve arbitrary scale and layout expressions. Keep the
existing import flag, with no new grammar or per-mark transposition. This
changes behavior only for the unreleased feature.

1. `refactor(core): use one rotation boundary for transposed imports`.
   ViewFactory and RotatedView own validation, lifecycle, local overrides and
   the physical import scope. Remove the switch and spec rewriting. Keep URL
   origins, dynamic scale registration, right-side defaults and useful failure
   tests. Check a layered template, RefSeq and the histogram example. Update
   grammar docs and the existing changeset.
2. `fix(core): arbitrate gestures across rotated track boundaries`.
   Use existing event propagation and gesture ownership. Keep local rulers
   and brushes in authored coordinates and import controls in displayed
   coordinates. Check competing gestures, interval translation, hover leave,
   wheel and drag navigation in the browser, including an adjacent host.
3. `feat(core): render rotated tracks on Canvas2D`. Keep clips and opacity
   surfaces in the right frame. Verify pixels, picking and export alongside
   the existing WebGL and WebGPU cases.
4. `feat(core): embed rotated raster runs in SVG`. Convert local crop bounds
   to canvas coordinates and compensate once at embedding. Exercise real
   dense and raster-only marks, including translated groups and opacity.
5. `feat(webgpu-renderer): support placement sets in rotated draws`. Keep
   placement coordinates local to the draw and clipping in canvas coordinates.
   Check picking, asymmetric placements, culling and retained updates without
   Core. Connect repeated Core occurrences to that contract and test them.

Review integration with the four-sided Hi-C example, both row directions,
and existing renderer and view suites. Watch for double transforms, ownership
leaks, stale layout state, or extra work on ordinary draws. Nested rotation,
a new orientation API and expression compiler changes remain out of scope.

Review checks include overriding named local parameters, dragging outside the
plot, rotating the Canvas software picking buffer, isolating SVG runs at both
frame edges and testing WebGPU draw-index and per-instance placements.
