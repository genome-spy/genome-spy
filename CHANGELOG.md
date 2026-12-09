# Change Log

All notable changes to this project will be documented in this file.
Releases after v1.0.0 use user-written [Changesets](.changeset/README.md) notes.
Earlier entries were generated from Conventional Commits and are preserved below.

## [1.4.0](https://github.com/genome-spy/genome-spy/compare/v1.3.0...v1.4.0) (2026-12-09)

GenomeSpy 1.4.0 introduces a columnar dataflow engine that reduces memory use
and makes large datasets faster to explore. The new raster mark draws dense
grids and Hi-C contact maps from [HiGlass](https://higlass.io/) or Juicer `.hic`
files. You can link brushes across different scatterplot embeddings, resize
interval brushes by dragging their edges, and show tracks based on zoom or other
parameters. Playground adds PNG and SVG export dialogs shared with the App
through [GenomeSpy UI Components](https://github.com/genome-spy/ui-components).

### New features

- **Core:** Add a `raster` mark for dense heatmaps, sequence alignments, and
  decoded images.

  Load Hi-C contact maps from HiGlass or Juicer `.hic` files as you pan and
  zoom. Triangle projection aligns contact maps and annotations on one genomic
  axis. Juicer files can switch between stored normalizations through a bound
  parameter. The `higlassfall` and `juiceboxred` color schemes are available for
  heatmaps.

  Raster cells support tooltips and selection conditions, and a cell field can
  drive color or opacity. SVG export embeds raster layers as images and
  preserves surrounding vector marks.
  ([#757](https://github.com/genome-spy/genome-spy/pull/757))
  [@tuner](https://github.com/tuner)

- **App, Core:** Control view visibility with parameter expressions and the
  embedding API.

  Use a boolean expression for `visible` on a view or import site. For example,
  `span(domain('x')) < 10000` shows a sequence track at close zoom. Embedders
  can set a view's manual visibility through `ViewHandle.visibility` and restore
  saved choices before the first layout and data load with
  `initialVisibilityOverrides`.

  Hidden views release their layout space and retain loaded data and selections.
  In App, the embedding API shares manual choices with View settings, and
  restored bookmarks update the parameters that drive expression-controlled
  tracks. Startup URL bookmarks take precedence in standalone App.
  ([#741](https://github.com/genome-spy/genome-spy/pull/741),
  [#742](https://github.com/genome-spy/genome-spy/pull/742))
  [@tuner](https://github.com/tuner)

- **Core:** Link scatterplots by testing a brush against fields that are
  independent of each plot's position encodings.

  Use `"project": "source"` to pick up the coordinate fields from the view that
  declares the brush.
  ([#804](https://github.com/genome-spy/genome-spy/pull/804))
  [@tuner](https://github.com/tuner)

- **App, Playground:** Save PNG and SVG in Playground with the same export
  dialogs as GenomeSpy App.

  Playground offers separate Save PNG and Save SVG actions. The PNG dialog
  supports scale and background settings, and the SVG dialog previews which
  layers will be rasterized. Playground's toolbar menus support keyboard
  navigation and announce the selected renderer.

  App and Playground use controls from the standalone
  `@genome-spy/ui-components` package. App gains keyboard-accessible tabs,
  accessible labels for selection and threshold controls, and a
  keyboard-scrollable data preview. Escape clears the MultiSelect search while
  preserving selected values. Applications can theme the shared controls and
  native form fields with scoped CSS custom properties.
  ([#756](https://github.com/genome-spy/genome-spy/pull/756))
  [@tuner](https://github.com/tuner)

- **Core:** Add `hs1` as a built-in genome assembly for plotting UCSC
  T2T-CHM13v2.0 coordinates.
  ([`15aae2c`](https://github.com/genome-spy/genome-spy/commit/15aae2ca2e7e84b789681b696e73b06ca16667e2))
  [@tuner](https://github.com/tuner)

- **Core:** Place point borders inside, centered on, or outside the point with
  `strokeAlign`. ([#750](https://github.com/genome-spy/genome-spy/pull/750))
  [@okunator](https://github.com/okunator)

- **Core:** Add `bedColor()` to use BED item colors directly in mark encodings.

  The BED loader exposes `itemRgb` on every row so that one track can use a
  fallback color for files without a color column.
  ([#748](https://github.com/genome-spy/genome-spy/pull/748))
  [@tuner](https://github.com/tuner)

- **Core:** Set text color and fill opacity through the `fill` and `fillOpacity`
  properties and encoding channels.

  Explicit `fill` takes precedence over `color`. Fill opacity multiplies mark
  opacity, so data-driven fill alpha can be combined with a constant opacity for
  the mark. ([#679](https://github.com/genome-spy/genome-spy/pull/679),
  [#691](https://github.com/genome-spy/genome-spy/pull/691))
  [@okunator](https://github.com/okunator)

- **Core:** Add the `categoricalCoverage` transform for summarizing overlapping
  intervals by category.

  It reports per-category counts and the total number of called intervals for
  each covered span, supporting frequency tracks for sample groups. Tooltips
  work with inputs that already have picking IDs, and gaps remain empty despite
  floating-point rounding.
  ([#762](https://github.com/genome-spy/genome-spy/pull/762))
  [@tuner](https://github.com/tuner)

- **Core:** Bind categorical legends directly to conditional encodings.

  A color legend can select categories while the same color channel draws
  excluded points in gray.
  ([`edf6104`](https://github.com/genome-spy/genome-spy/commit/edf61040901fecfd62a39e5dfcd37a6e8a729402))
  [@tuner](https://github.com/tuner)

- **Core:** Project categorical selections directly onto data fields in
  conditional encodings.
  ([`6c5f43b`](https://github.com/genome-spy/genome-spy/commit/6c5f43b97d7565fb6cf9c27a9d21e85e55c5b213))
  [@tuner](https://github.com/tuner)

- **Core:** Allow `lookup` to read chromosome metadata from the `axisGenome`
  data source.

  Use the assembly's chromosome order, parity, or size in encodings and
  transforms, such as alternating chromosome colors in a Manhattan plot.
  ([`ebdbef8`](https://github.com/genome-spy/genome-spy/commit/ebdbef8c692ef303b6af59d718648c84ffaafa1d))
  [@tuner](https://github.com/tuner)

- **Core, Inspector:** Inspect available, requested, and loaded dataflow fields
  in the Inspector and through the Core debug snapshot.

  The field inventory can show declared source columns and Project aliases even
  when no rows are available. Programmatic callers can omit row previews to
  inspect field metadata alone.
  ([#813](https://github.com/genome-spy/genome-spy/pull/813))
  [@tuner](https://github.com/tuner)

- **Core:** Encode numeric values and CSS color strings directly from fields
  with `scale: null`.

  Direct color encodings work on `color`, `fill`, and `stroke`. These direct
  numeric and color encodings can omit `type`. A disabled scale applies to the
  encoding that declares it, so layered views can mix direct and scaled values
  on the same channel.
  ([#718](https://github.com/genome-spy/genome-spy/pull/718),
  [#747](https://github.com/genome-spy/genome-spy/pull/747))
  [@tuner](https://github.com/tuner)

- **Core:** Add a diverging stack offset that places positive values above zero
  and negative values below zero in the same stack.
  ([#763](https://github.com/genome-spy/genome-spy/pull/763))
  [@tuner](https://github.com/tuner)

- **Core:** Show download progress for eager URLs and BigWig, BigBed, BAM,
  Tabix, and raw FigWig viewport reads when a single download or reader call
  provides a byte total.

  The indicator reveals a fixed-width percentage after half a second and
  switches to `Processing...` while GenomeSpy prepares the downloaded data. BAM
  and Tabix sources show `Loading index...` during slow index setup. Embedders
  can observe the same activity through `dataLoading`.
  ([#811](https://github.com/genome-spy/genome-spy/pull/811))
  [@tuner](https://github.com/tuner)

- **Core:** Add the `formatUnit()` expression function for labels such as
  `20 kb` and `1.5 km`.
  ([`b36f664`](https://github.com/genome-spy/genome-spy/commit/b36f664d8b9e2f51a7dd225c22d7a164ec321450))
  [@tuner](https://github.com/tuner)

- **Core:** Use touch to place rulers and draw or move interval brushes.

  On fixed plots, unfiltered press-driven rulers update as soon as a finger
  lands. On zoomable plots, one-finger dragging pans by default. Rulers and
  brushes can bind finger dragging to a control to switch between the tool and
  panning. ([#723](https://github.com/genome-spy/genome-spy/pull/723))
  [@tuner](https://github.com/tuner)

- **Core:** Add the `joinaggregate` shorthand to attach group statistics to each
  input row.
  ([`03729f4`](https://github.com/genome-spy/genome-spy/commit/03729f4be36021aaed6009d58ee5b440490421bc))
  [@tuner](https://github.com/tuner)

- **Core:** Add legend title anchoring and text alignment with `titleAnchor` and
  `titleAlign`.

  Titles can be centered or aligned to either end of the legend body while
  preserving existing placement by default.
  ([`c904ff8`](https://github.com/genome-spy/genome-spy/commit/c904ff898f89398302bf5a49bcf6da7af1e8cf78))
  [@tuner](https://github.com/tuner)

- **Core:** Publish rows as a named dataset with the `publish` transform.

  Later lookups and descendant views can reuse the table by name. Readers update
  when the input pipeline recomputes.
  ([#715](https://github.com/genome-spy/genome-spy/pull/715))
  [@tuner](https://github.com/tuner)

- **Core:** Add `axis.tickEndpoints` to include ticks at the exact limits of a
  continuous scale.

  The ticks follow domain updates without changing the scale. An `"only"` mode
  omits intermediate ticks, and the `"igv-axis"` style combines it with compact,
  inward-flushed labels. Explicit `values` continue to take precedence, and
  discrete axes ignore the option.
  ([#697](https://github.com/genome-spy/genome-spy/pull/697))
  [@okunator](https://github.com/okunator)

- **Core:** Configure how much extra detail selected points receive during
  semantic zoom.

  The point mark's `semanticZoomFraction` accepts separate baseline and selected
  fractions. Both can use expressions to adapt to parameters such as an estimate
  of brush size.
  ([`711ae4b`](https://github.com/genome-spy/genome-spy/commit/711ae4beae9fbc83814c1576d20090286f7871e4))
  [@tuner](https://github.com/tuner)

- **Core:** Use `project.exclude` to remove columns while keeping the rest.

  A leading `project` with an explicit field list lets Parquet, BAM, and indexed
  VCF sources skip reading unused fields, even after leading exclusions. Parquet
  can also fetch fewer bytes when the server supports HTTP range requests.
  ([#813](https://github.com/genome-spy/genome-spy/pull/813))
  [@tuner](https://github.com/tuner)

- **Core:** Support expressions for padding on band and index scales.

  Shared scales can adjust spacing as parameters change. For example, a sequence
  view can reveal gaps between bases as the user zooms in.
  ([#514](https://github.com/genome-spy/genome-spy/pull/514))
  [@tuner](https://github.com/tuner)

- **App, Core:** Limit the width of long sample labels in the sidebar with an
  ellipsis or a fade at the column edge. Tooltips and menus show the full sample
  names. ([#765](https://github.com/genome-spy/genome-spy/pull/765))
  [@tuner](https://github.com/tuner)

- **Core:** Add width-driven aspect ratios for standalone and concatenated
  plots.

  Set `width: "container"` and `aspectRatio: 1` to keep a plotting area square
  as the container resizes. Concatenations reserve the resulting height so
  charts below the plot move with it. A vertical viewport can clip the plot
  without changing its aspect ratio. An auto-height embed stays stable when a
  width-consuming page scrollbar would otherwise repeatedly appear and
  disappear. ([#806](https://github.com/genome-spy/genome-spy/pull/806))
  [@tuner](https://github.com/tuner)

### Improvements

- **App, Core, Inspector:** GenomeSpy Core and App now use a columnar dataflow
  engine. The change spans data loading, transforms, and rendering. Arrow IPC,
  Parquet, CSV, and TSV sources can supply columns directly. Transforms can
  share those buffers, and renderers can read columns when preparing marks. This
  reduces allocations and speeds up interactions such as regrouping samples and
  loading new windows in large genomic tracks. Dense BAM views also use less
  memory.

  The new architecture lays the groundwork for running parts of a visualization
  pipeline in Web Workers, WebAssembly, on GPUs, or on remote servers. Typed
  buffers give those integrations a way to avoid repeatedly serializing and
  rebuilding JavaScript records. Arrow IPC provides a standard way to exchange
  columnar batches with external processes.

  The engine supports existing specifications and documented embedding APIs,
  including row-based inputs. Supply inherited values and values from getters as
  own enumerable data properties on JavaScript rows. Set a stable `key` on
  `displace2d` to retain progressive label placement across data updates.
  Keyless placement starts fresh when upstream data changes. Integrations that
  imported internal row-engine modules should migrate to the documented
  embedding or readback APIs.

  App summary tracks merge locus, index, and quantitative x positions in
  ascending order. For categorical x, they follow the group's sample order and
  preserve row order within each sample.

  Applications that already have data in columns can update named datasets with
  the experimental `datasets.setColumns()` API. GenomeSpy borrows the supplied
  arrays and buffers, so treat them as read-only after publication. The Dataflow
  inspector highlights unfinished nodes.
  ([#766](https://github.com/genome-spy/genome-spy/pull/766),
  [#816](https://github.com/genome-spy/genome-spy/pull/816),
  [`ad8cee1`](https://github.com/genome-spy/genome-spy/commit/ad8cee19a2cf3a0d6fde2a9cad99eb028b9c75c7))
  [@tuner](https://github.com/tuner)

- **App, Core:** Restore bookmarks faster when they rebuild sample metadata
  columns.

  GenomeSpy updates shared scales, axes, and legends in fewer passes as metadata
  columns are removed and rebuilt.
  ([#801](https://github.com/genome-spy/genome-spy/pull/801),
  [#797](https://github.com/genome-spy/genome-spy/pull/797))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce allocations when loading in-memory Parquet datasets with
  `datasets.load()`.
  ([`d907cc8`](https://github.com/genome-spy/genome-spy/commit/d907cc812d9d432aa61a2ed1527d069ede51bc85))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up selection filters on large datasets.

  Category filters use dictionary lookups, and interval brushes filter numeric
  columns faster along either or both axes. Empty selections that keep every row
  skip the scan, and counts by dictionary-encoded or unsigned byte keys update
  faster as a brush moves.
  ([`ad6ce5d`](https://github.com/genome-spy/genome-spy/commit/ad6ce5d037b8573305095e575675c9847befd32d),
  [`9ba805a`](https://github.com/genome-spy/genome-spy/commit/9ba805a39788abbd1ca4acf9454ff1efe48a524e))
  [@tuner](https://github.com/tuner)

- **App:** Load the experimental Agent API statically to fix a build warning and
  avoid a larger compressed startup payload in the standalone browser build.
  Import `createAgentApi` from `@genome-spy/app/agentApi`.
  ([`b8eb124`](https://github.com/genome-spy/genome-spy/commit/b8eb124ef3b9044423da6695b199ef8e0f190f3c))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up recomputation of the purity/ploidy grid in the interactive
  ASCAT example while preserving its fit scores. Aggregate also speeds up dense
  numeric sums and grouped counts when inputs supply compatible group
  boundaries.
  ([`596f5e3`](https://github.com/genome-spy/genome-spy/commit/596f5e3dc0a9bff8f66dd7cb3f9bb620f9f7a00d))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up whole-partition `window` and `joinaggregate` calculations
  and grouped `aggregate` on large data batches.
  ([#719](https://github.com/genome-spy/genome-spy/pull/719))
  [@tuner](https://github.com/tuner)

- **App, Core:** Speed up deriving sample metadata from genomic intervals and
  discovering feature values for filters by reading matching features first.
  ([#796](https://github.com/genome-spy/genome-spy/pull/796))
  [@tuner](https://github.com/tuner)

- **Core:** Resize positional and gradient legend interval brushes by dragging a
  visible edge. ([#794](https://github.com/genome-spy/genome-spy/pull/794),
  [`94291f2`](https://github.com/genome-spy/genome-spy/commit/94291f2a16017b250befa2b808e534be2d784051))
  [@shenlu89](https://github.com/shenlu89) [@tuner](https://github.com/tuner)

- **Core:** Adapt tick density in logarithmic gradient legends to the ramp
  length.

  Longer ramps can show unlabeled minor ticks. Explicit `legend.values` receive
  a label at every supplied in-range tick.
  ([`fe70b8f`](https://github.com/genome-spy/genome-spy/commit/fe70b8ff4b23af5438bcefaa8bb5cb702b01dc58))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce the download size of the prebuilt Core ES and UMD browser
  bundles. ([#725](https://github.com/genome-spy/genome-spy/pull/725),
  [#730](https://github.com/genome-spy/genome-spy/pull/730),
  [#726](https://github.com/genome-spy/genome-spy/pull/726))
  [@tuner](https://github.com/tuner)

- **Core:** Use expressions to set ordinal scale ranges and choose named color
  schemes.

  A parameter can switch a palette or scheme and update marks and legends while
  preserving the scale domain.
  ([#761](https://github.com/genome-spy/genome-spy/pull/761))
  [@tuner](https://github.com/tuner)

- **Core:** Load large categorical datasets faster by preserving encoded labels
  and deferring Arrow string decoding until needed.

  `datasets.load()` preserves string dictionaries in Arrow IPC files and
  streams. Callers can reuse the input buffer after loading. Eligible scales and
  transforms reuse encodings for repeated labels. Strict categorical filters and
  `upper` or `lower` formulas can evaluate each label once per data block, and
  grouping can order rows by genomic position within each sample faster.
  ([`196fa88`](https://github.com/genome-spy/genome-spy/commit/196fa88380cdba21be6a7208d663ffa2a866e7c6),
  [#807](https://github.com/genome-spy/genome-spy/pull/807),
  [#786](https://github.com/genome-spy/genome-spy/pull/786))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up sorting large datasets by a column of consecutive, unique
  ranks.
  ([`3563b81`](https://github.com/genome-spy/genome-spy/commit/3563b8164727f56edb46d579f880bb6f3ead5875))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce memory usage when loading gzip-compressed URL data.
  ([#728](https://github.com/genome-spy/genome-spy/pull/728))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up grouped row counts on large datasets with compact
  categorical or byte columns, reducing the time to load and update summary
  views.
  ([`5762ebf`](https://github.com/genome-spy/genome-spy/commit/5762ebf19872013f57dfeaa33c5b198aa4f20c0d))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce temporary memory use when running `displace2d` on faceted
  data. ([#727](https://github.com/genome-spy/genome-spy/pull/727))
  [@tuner](https://github.com/tuner)

- **Core:** Remove the `@genome-spy/core/utils/setOperations.js` deep import.

  Replace these helpers with native `Set` methods. To preserve the former
  `intersection(a, b)` iteration order, filter the second set against the first
  and construct a new set from the result.
  ([`5278fb7`](https://github.com/genome-spy/genome-spy/commit/5278fb70d166b4e76f98e27b6c0a15593d565365))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce startup time for point plots with semantic zoom by sampling
  scores directly from the data columns.
  ([`78c901b`](https://github.com/genome-spy/genome-spy/commit/78c901b4e20928acdef0b0dea1069686f7c1340e))
  [@tuner](https://github.com/tuner)

- **App, Core:** Reduce download sizes for the Core and App JSON Schemas by
  sharing repeated definitions.
  ([#744](https://github.com/genome-spy/genome-spy/pull/744),
  [#745](https://github.com/genome-spy/genome-spy/pull/745))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up sample group summaries by reusing shared columns when
  merging sample facets. Shared categorical dictionaries stay encoded through
  the merge. ([#786](https://github.com/genome-spy/genome-spy/pull/786))
  [@tuner](https://github.com/tuner)

- **Core:** Reject new scale declarations that would change an existing shared
  scale during view insertion.

  Declare shared scale settings before inserting views, or use an independent
  scale in the inserted view. Inserted tracks can still contribute data to
  inferred shared domains.

  Removing a track keeps surviving shared-scale declarations applied.
  ([#799](https://github.com/genome-spy/genome-spy/pull/799))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce redundant WebGL uniform uploads during scrolling, panning,
  and zooming. ([#751](https://github.com/genome-spy/genome-spy/pull/751))
  [@tuner](https://github.com/tuner)

- **Core:** Speed up Canvas rendering and picking for eligible rule, tick, text,
  arrow, and endpoint-bounded link marks by indexing them along the x-axis.
  ([#659](https://github.com/genome-spy/genome-spy/pull/659))
  [@tuner](https://github.com/tuner)

### Fixes

- **App:** Prevent the metadata column picker from adding a suggestion for an
  earlier query when you type and press Enter quickly.
  ([`841df65`](https://github.com/genome-spy/genome-spy/commit/841df65aa017196c772868addd331d8edbac4cdf))
  [@tuner](https://github.com/tuner)

- **App:** Make App dialogs close reliably with animations disabled, announce
  their titles to screen readers, and use a short fade for users who prefer
  reduced motion.
  ([`89b0eee`](https://github.com/genome-spy/genome-spy/commit/89b0eee7275c473edcd03f0e278734b4bdf87c50))
  [@tuner](https://github.com/tuner)

- **Core:** Apply WebGL view opacity to arrows and points after combining their
  fill and stroke paints.
  ([#694](https://github.com/genome-spy/genome-spy/pull/694),
  [#673](https://github.com/genome-spy/genome-spy/pull/673))
  [@okunator](https://github.com/okunator)

- **Core:** Honor axis tick label limits, alignment, and baseline during
  rendering and layout.

  Label alignment and baseline respect named axis styles and axis configuration.
  ([`447df59`](https://github.com/genome-spy/genome-spy/commit/447df59cb448394cd8f66e5ad3ea6c933cc7bc0b),
  [`d688411`](https://github.com/genome-spy/genome-spy/commit/d6884111992f913c4c88f395b2907d939d9c7db0))
  [@tuner](https://github.com/tuner)

- **Core:** Keep zero-valued windows in the GC heatmap and sashimi coverage
  examples. The sashimi coverage axis starts at zero.
  ([`56f8cef`](https://github.com/genome-spy/genome-spy/commit/56f8cef080482ad272e4937fe9f43c4e34f42656))
  [@tuner](https://github.com/tuner)

- **Core:** Keep hover and rendering working when track changes dispose an axis
  or guide before the next layout is ready.
  ([#722](https://github.com/genome-spy/genome-spy/pull/722))
  [@okunator](https://github.com/okunator)

- **Core:** Cancel in-flight data downloads when a URL source reloads or is
  removed.
  ([`a7ff03a`](https://github.com/genome-spy/genome-spy/commit/a7ff03af48859d2be5326e79df92a6ab5ee25448))
  [@tuner](https://github.com/tuner)

- **Core:** Cancel obsolete fixed-window reads when the viewport moves, even
  while the next read waits for debounce. Keep reads that still cover the
  viewport.

  Skip queued reads when the current window size no longer allows detail, and
  clear the loading indicator when a reload is skipped.
  ([#721](https://github.com/genome-spy/genome-spy/pull/721))
  [@okunator](https://github.com/okunator)

- **Core:** Keep canvas drags attached to their initiating pointer across the
  plot boundary and clear the gesture if the browser cancels it.
  ([`7333f13`](https://github.com/genome-spy/genome-spy/commit/7333f13a7018ec5589ca1405aea0c5859623f629))
  [@tuner](https://github.com/tuner)

- **App:** Keep sample labels below sticky summaries when scrolling in close-up
  view.
  ([`d9c18e8`](https://github.com/genome-spy/genome-spy/commit/d9c18e8fac2df9b2ee2db925882b388719699ac1))
  [@tuner](https://github.com/tuner)

- **Core:** Show identical loading indicators only once when layered views share
  the same bounds.
  ([`2d8a33d`](https://github.com/genome-spy/genome-spy/commit/2d8a33d9b103952b1892aea8c344c76a296114b8))
  [@tuner](https://github.com/tuner)

- **Core:** Fix wrapped legend layout when the set of active legends changes.

  Hiding or showing a legend no longer reuses row positions from the previous
  legend list, preventing layout errors between layout passes.
  ([#696](https://github.com/genome-spy/genome-spy/pull/696))
  [@okunator](https://github.com/okunator)

- **Core:** Fix clicks on layered marks that share a point selection.
  ([#757](https://github.com/genome-spy/genome-spy/pull/757))
  [@tuner](https://github.com/tuner)

- **Core:** Honor explicit band endpoints on grouped rectangles so outlines can
  include the full last category.
  ([`7421666`](https://github.com/genome-spy/genome-spy/commit/74216666858945d3cdbfef6cd84e4069d4bcdad6))
  [@tuner](https://github.com/tuner)

- **Core:** Keep inward SVG polygon-point borders inside their nominal
  silhouettes, with constant-width bands around concave corners.
  ([#680](https://github.com/genome-spy/genome-spy/pull/680))
  [@okunator](https://github.com/okunator)

- **Core:** Prevent pointer movement from interrupting rendering while new
  legends are being laid out.
  ([#795](https://github.com/genome-spy/genome-spy/pull/795))
  [@okunator](https://github.com/okunator)

- **Core:** Keep legends displayed in outer grids when views change inside a
  nested concat.
  ([`c226202`](https://github.com/genome-spy/genome-spy/commit/c226202993761325553e8a792ac2a0038ac2b9a4))
  [@tuner](https://github.com/tuner)

- **Playground:** Keep the Playground editor and visualization usable when
  browser storage is blocked or full, and show when local autosave is
  unavailable.
  ([`81ff68b`](https://github.com/genome-spy/genome-spy/commit/81ff68b0889de1dde10562778e3ccc0918063404))
  [@tuner](https://github.com/tuner)

- **Playground:** Preserve focus on Playground parameter controls when example
  documentation loads.
  ([`896dce3`](https://github.com/genome-spy/genome-spy/commit/896dce3bbc8d7a022103136f25561ae22141c1d4))
  [@tuner](https://github.com/tuner)

- **Playground:** Keep keyboard focus inside the Playground Examples drawer
  while it is open and give the Examples and Export Image dialogs accessible
  names.
  ([`59bfc5a`](https://github.com/genome-spy/genome-spy/commit/59bfc5ae7591f55868a2dfb8349f6ce7da2105d2))
  [@tuner](https://github.com/tuner)

- **Playground:** Keep Playground toolbar menus centered in browsers without CSS
  anchor positioning.
  ([`c9d6d21`](https://github.com/genome-spy/genome-spy/commit/c9d6d214d212458d773ae5918aa6e091bfcfd70e))
  [@tuner](https://github.com/tuner)

- **Playground:** Open Playground specs that use the `publish` transform without
  prompting for file uploads for datasets computed by the spec.
  ([`cbdcea5`](https://github.com/genome-spy/genome-spy/commit/cbdcea55b190cc1b4c2c979cca6eca9388cccc65))
  [@tuner](https://github.com/tuner)

- **Playground:** Keep the Playground editor and URL in sync when switching
  examples or navigating history, and show an error if a linked specification
  cannot be loaded.
  ([`7022727`](https://github.com/genome-spy/genome-spy/commit/7022727393e5351702c6d540ece9b557596051a1))
  [@tuner](https://github.com/tuner)

- **Playground:** Resize the main Playground panes with a keyboard, touchscreen,
  or pen in both layout orientations.
  ([`fa052e9`](https://github.com/genome-spy/genome-spy/commit/fa052e99c0b1142641e8de79d893f5249c0e572b))
  [@tuner](https://github.com/tuner)

- **Playground:** Show which Playground uploads failed, keep valid files from
  the same selection, and show an empty preview for datasets with no rows.
  ([`422fbf3`](https://github.com/genome-spy/genome-spy/commit/422fbf39e60799133290bc8c9ccf6edd1177f1ad))
  [@tuner](https://github.com/tuner)

- **Core:** Anchor overlay titles to the plot area in composed views with axes,
  legends, facet headers, or surrounding panels.
  ([`e64a179`](https://github.com/genome-spy/genome-spy/commit/e64a179a2a4c513a5641cabcd267252b8b208a58))
  [@tuner](https://github.com/tuner)

- **Core:** Preserve WebGL arrow hits when empty areas of later arrow quads
  overlap them. Transparent borders retain their existing geometric picking
  extent. ([#669](https://github.com/genome-spy/genome-spy/pull/669))
  [@okunator](https://github.com/okunator)

- **Core:** Fix WebGL rendering when a fill, stroke, or color expression returns
  null. ([#682](https://github.com/genome-spy/genome-spy/pull/682))
  [@okunator](https://github.com/okunator)

- **Core:** Skip the canvas entrance animation when the browser requests reduced
  motion.
  ([`6072882`](https://github.com/genome-spy/genome-spy/commit/60728821bfe301500b8176d32240eb09c4d93eac))
  [@tuner](https://github.com/tuner)

- **Core:** Restore responsive tooltips and mark picking in visualizations with
  millions of records.
  ([`0f85fde`](https://github.com/genome-spy/genome-spy/commit/0f85fde611c1a6d0d1157c70f95a6bcc12dfe3f0))
  [@tuner](https://github.com/tuner)

- **App:** Restore the group column and its labels when samples are grouped
  interactively.
  ([`9924e14`](https://github.com/genome-spy/genome-spy/commit/9924e1471de4f1b10767cd9123f32c726aaf495f))
  [@tuner](https://github.com/tuner)

- **Core:** Show WebGL marks on first load when their data arrives after layout.
  ([`5131ebb`](https://github.com/genome-spy/genome-spy/commit/5131ebb7cee4ad4695f89d96319aa25d3b06948f))
  [@tuner](https://github.com/tuner)

- **Core:** Stop disposed visualizations from reacting to display pixel ratio
  changes.
  ([`2457330`](https://github.com/genome-spy/genome-spy/commit/2457330ae69320676128788548d0f2b9a4beea03))
  [@tuner](https://github.com/tuner)

- **App:** Keep metadata rows aligned with samples when an attribute is named
  `sample` or `_sampleId`. Hide sample marks when summaries and group gaps
  consume the available height.
  ([#660](https://github.com/genome-spy/genome-spy/pull/660))
  [@tuner](https://github.com/tuner)

- **App:** Infer sample IDs from the main data tracks even when their scales are
  independent. ([#793](https://github.com/genome-spy/genome-spy/pull/793))
  [@tuner](https://github.com/tuner)

- **Core:** Keep radio buttons for same-named parameters independent across
  views and embeds.

  Assistive technologies can now read radio group labels and parameter input
  help text in context.
  ([`b23683c`](https://github.com/genome-spy/genome-spy/commit/b23683c915502dde77ddbf738039bb7811ebcf1b))
  [@tuner](https://github.com/tuner)

- **Core:** Keep repeated arrowhead spacing and count unchanged when border
  width changes, including transparent borders. WebGL also preserves wide
  borders across repeat boundaries and beyond the endpoint heads.
  ([#668](https://github.com/genome-spy/genome-spy/pull/668))
  [@okunator](https://github.com/okunator)

- **Core:** Keep distinct `stack` groups separate when grouping fields contain
  commas or have values of different types.
  ([`b030e3d`](https://github.com/genome-spy/genome-spy/commit/b030e3d4d6e052d519fef655fb349dd7e17204b0))
  [@tuner](https://github.com/tuner)

- **Core:** Fix WebGL rendering for channel expressions that use parameters
  without referencing data fields.
  ([`1e9ec0c`](https://github.com/genome-spy/genome-spy/commit/1e9ec0c2ebf210145db909474f92d1d00753e757))
  [@tuner](https://github.com/tuner)

- **Core:** Reduce memory use when previewing and exporting dense layers as
  raster images in SVG.
  ([`23c567c`](https://github.com/genome-spy/genome-spy/commit/23c567cca73e0eff0b1181b69395686d61d6cf70))
  [@tuner](https://github.com/tuner)

- **Core:** Apply SVG rectangle view opacity after foreground fill, hatch and
  stroke paints combine, including minimum-size fading.
  ([#678](https://github.com/genome-spy/genome-spy/pull/678))
  [@okunator](https://github.com/okunator)

- **Core:** Fade each SVG view as a group so overlapping marks retain the same
  view opacity, including exports with embedded raster images.
  ([#706](https://github.com/genome-spy/genome-spy/pull/706))
  [@okunator](https://github.com/okunator)

- **Embed Examples:** Keep charts interactive when readers return to an
  embedding example with the browser's Back button. Improve mobile sizing and
  keyboard focus, and let readers open the annotation form from a brushed region
  using a button or right-click.
  ([`c485b1f`](https://github.com/genome-spy/genome-spy/commit/c485b1ff7ae294c28e0819ed153244d4f1e5ca6e))
  [@tuner](https://github.com/tuner)

- **Core:** Prevent invalid logarithmic legends while data is loading.
  ([#757](https://github.com/genome-spy/genome-spy/pull/757))
  [@tuner](https://github.com/tuner)

- **Core:** Update existing WebGL marks when an attached layer adds a band
  offset range expression or reverses a shared index scale.
  ([`720650b`](https://github.com/genome-spy/genome-spy/commit/720650b0368750ebda18690437c521cb58aaa8dc),
  [`3459ea0`](https://github.com/genome-spy/genome-spy/commit/3459ea02bbcd10d3c7f56680583ce3b7d744fd78))
  [@tuner](https://github.com/tuner)

- **Core:** Smooth the repeat edges of vertical, horizontal and grid rectangle
  hatches in WebGL. ([#708](https://github.com/genome-spy/genome-spy/pull/708))
  [@okunator](https://github.com/okunator)

- **Core:** Keep WebGL text visible between opposing viewport-edge fade regions,
  including large, rotated and ranged labels.
  ([#681](https://github.com/genome-spy/genome-spy/pull/681))
  [@okunator](https://github.com/okunator)

- **Core:** Preserve translucent colors when exporting WebGL views as
  transparent PNG images.
  ([#707](https://github.com/genome-spy/genome-spy/pull/707))
  [@okunator](https://github.com/okunator)

- **Core:** Fix clipped tips on WebGL triangle points with wide borders so the
  full border renders and can be picked.
  ([#746](https://github.com/genome-spy/genome-spy/pull/746))
  [@okunator](https://github.com/okunator)

## [1.3.0](https://github.com/genome-spy/genome-spy/compare/v1.2.0...v1.3.0) (2026-11-04)

GenomeSpy 1.3.0 adds [Figwig](https://github.com/jmschrei/figwig) support for
multiple signal tracks and embedded sample metadata, zoomable categorical scales
with grouping gaps and dendrograms, and interactive legends for category
selection and numeric range brushing. The App supports changing sample cohorts
in place, while data-derived reactive parameters and new coordinate and
record-search utilities support embedding applications. Rule marks gain explicit
fills and configurable border alignment, alongside fixes for transparency,
categorical domain updates, shared highlighting, and WebGL resource cleanup.

### New features

- **Core:** Add explicit fills and configurable borders to rule marks. `fill`
  takes precedence over `color`, `size` controls body thickness, and
  `strokeAlign` places borders inside, centered on, or outside the body,
  including through parameter expressions. Fill and stroke opacity can be
  controlled independently, with translucent strokes blending over the fill
  where they overlap. Canvas retains its documented approximation for alignment,
  blending, caps, and dashes. ([#657](https://github.com/genome-spy/genome-spy/pull/657), [#644](https://github.com/genome-spy/genome-spy/pull/644), [#649](https://github.com/genome-spy/genome-spy/pull/649)) [@okunator](https://github.com/okunator)

- **Core:** Support dendrograms on categorical band scales, so heatmaps can encode original
  sample and gene IDs. Each supplied tree can publish its ordered leaf categories
  to a shared scale through `domainParam` and parameter pushing, including when the
  tree presentation is hidden. Shared outputs use bare ancestor parameter
  declarations, with ownership inferred from the publishing transform. Existing
  index-scale dendrograms remain compatible. ([#600](https://github.com/genome-spy/genome-spy/pull/600)) [@tuner](https://github.com/tuner)

- **Core:** Separate selected heat-map rows and columns with fixed-width grouping gaps on
  categorical band and point scales. Gap boundaries follow category values through
  domain reordering, and step-sized views reserve space for gaps while preserving
  their base step, including partially visible gaps on index and locus scales. ([#642](https://github.com/genome-spy/genome-spy/pull/642)) [@tuner](https://github.com/tuner)

- **App, App Agent, Core:** Add categorical membership to point selections with typed raw values, scoped
  selection APIs, and expression helpers including allocation-free membership tests.
  Link categorical positions, colors, and shapes across plots with independent scales.
  Category selections also support App history, bookmarks, and agent parameter
  actions without requiring record keys.

  Point capabilities and snapshots now distinguish `membership: "records"` from
  `"categories"`; after narrowing to `type: "point"`, check membership before reading
  record `data` or category `encodings` and `values`. For semantic-zoom sampling,
  record and interval leaves referenced by appearance conditions independently
  preserve their matching rows, including under `and` and `not`. Category leaves
  and conditions used only for drawing order do not preserve rows. ([#614](https://github.com/genome-spy/genome-spy/pull/614)) [@tuner](https://github.com/tuner)

- **App, Core:** Keep GenomeSpy App open while inserting, removing, or replacing its sample cohort.
  Replacement clears cohort metadata and history while preserving independent
  annotation tracks and navigation. Controls and bookmark persistence follow the
  attached cohort, with an explicit API for changing its bookmark context. Removed
  or failed views release their keyboard handlers and retained readers before their
  source URLs can be released. ([#631](https://github.com/genome-spy/genome-spy/pull/631)) [@tuner](https://github.com/tuner)

- **App, Core:** Add a [Figwig](https://github.com/jmschrei/figwig) lazy source
  for multiple signal tracks in one file, with reactive track selection and
  cached, viewport-focused reads. The default fast mode uses approximate,
  zero-filled summaries for overviews and raw values at close zooms; `mode: "exact"` computes missing-aware means from raw values. `maxSummaryPixels`
  controls summary detail. The App loads typed embedded track attributes as
  sample metadata and can derive sample IDs and labels from Figwig or matrix
  metadata without a separate sample-list file. ([#617](https://github.com/genome-spy/genome-spy/pull/617), [#627](https://github.com/genome-spy/genome-spy/pull/627), [`be31682`](https://github.com/genome-spy/genome-spy/commit/be31682a6c8596f0d7342c28538bf00a19b19be4), [`c5565d6`](https://github.com/genome-spy/genome-spy/commit/c5565d606cae8a129b67e798ef273269822120ad)) [@tuner](https://github.com/tuner)

- **App, Core:** Brush numeric ranges directly on continuous color legends and combine them with
  ordinary selection predicates across linked charts. Reaching the legend's
  numeric maximum removes the upper limit while keeping the full color key stable.
  Range brushes also work in sample-pane legends.
  Open ranges survive App bookmarks and undo/redo.
  Interval APIs read and clear shared values independently of brush hosts, and
  programmatic replacement cancels active gestures without restoring stale bounds. ([#643](https://github.com/genome-spy/genome-spy/pull/643)) [@tuner](https://github.com/tuner)

- **Core:** Bind categorical point selections to symbol legends to focus matching categories
  across plots. Legend symbols and labels show the selected categories while
  preserving configured styles, and selections work with existing APIs, history,
  and bookmarks. ([#637](https://github.com/genome-spy/genome-spy/pull/637)) [@tuner](https://github.com/tuner)

- **App, Core:** Parse and format genomic locations through the optional `@genome-spy/core/coordinates`
  entry, with optional validation against a locus scale's resolved assembly. App
  uses the same utilities, rejects invalid coordinate input, and leaves unknown bare
  names available for datum search. Custom contig names now take precedence over
  aliases, and locus domain readback correctly covers
  one-base views and fractional chromosome boundaries. The internal
  `Genome.parseInterval()` method was removed; use `parseCoordinates()`, which
  returns a tagged result containing chromosome-relative endpoints instead of
  whole-genome numeric offsets. Both parsers use zero-based half-open intervals. ([#616](https://github.com/genome-spy/genome-spy/pull/616)) [@tuner](https://github.com/tuner)

- **App, App Agent, Core:** Look up loaded searchable records through the optional `@genome-spy/core/search`
  entry without navigating or copying the full dataset. Bounded results include
  multiple loci, record-derived targets, and publication metadata for consumer-owned
  suggestions. App uses the shared lookup with field-labelled examples that refresh
  when opened after updates, retaining its navigation and sample-command policies.
  App Agent uses the same lookup and refreshed field examples, with explicit
  truncation metadata; coordinate parsing remains separate. ([#616](https://github.com/genome-spy/genome-spy/pull/616)) [@tuner](https://github.com/tuner)

- **Core:** Anchor scrollable views to the bottom or right with `anchor: "end"` in
  `viewportHeight` or `viewportWidth` size objects. Views keep their distance from
  that edge as dimensions change, align smaller content to it, and retain normal
  manual scrolling. Step-sized views also stay synchronized during animated
  navigation, avoiding transient jumps as row counts change. ([`8a4075b`](https://github.com/genome-spy/genome-spy/commit/8a4075b9ca8b3294d2f543d802894bd6b3f3c478)) [@tuner](https://github.com/tuner)

- **Core:** Publish read-only array parameters from data with the new `values` transform,
  for example to derive index-scale gaps from metadata. The new `branch`
  declaration forks the current input for summaries while preserving the main
  rows, and ordinary parameter changes can update outputs through cached replay.

  Lazy genomic sources can also publish outputs from successfully loaded windows.
  Aggregations span physical input files, and ungrouped empty input produces a
  count of zero. ([#575](https://github.com/genome-spy/genome-spy/pull/575)) [@tuner](https://github.com/tuner)

- **Core:** Enable zooming and panning on band and point scales while preserving their
  category domains and fixed-pixel grouping gaps. Configure an initial rank
  viewport or navigate it through the scale API. Band axes can optionally squeeze
  labels to fit their bands as the available space changes. ([#648](https://github.com/genome-spy/genome-spy/pull/648)) [@tuner](https://github.com/tuner)

### Improvements

- **Core:** Reduce the default WebGL font atlas download by 14.8 KiB using lossless WebP compression, preserving text rendering quality. ([#641](https://github.com/genome-spy/genome-spy/pull/641)) [@tuner](https://github.com/tuner)

### Fixes

- **Core:** Keep categorical positions, colors, and other ordinal styles aligned with the
  current explicit domain when categories are reordered, removed, or restored.
  This also fixes domains arriving after data has been encoded, while preserving
  category identity for picking and selections. ([#595](https://github.com/genome-spy/genome-spy/pull/595)) [@tuner](https://github.com/tuner)

- **Embed Examples:** Fix the dark-mode embedding example so the page background and text follow the
  selected appearance in production builds. ([`3fb9136`](https://github.com/genome-spy/genome-spy/commit/3fb91366849fa826686df16ef7817281cd038ea5)) [@tuner](https://github.com/tuner)

- **Core:** Work around rectangle and arrow shader compilation failures in Firefox on affected
  OpenGL drivers, including NVIDIA on Linux. The workaround has not yet been tested
  on the affected Firefox/NVIDIA/Linux setup. ([#583](https://github.com/genome-spy/genome-spy/pull/583)) [@tuner](https://github.com/tuner)

- **App:** Fix sample grouping when a group's title equals its name. Group labels now load
  without a missing-field error, allowing grouped visualizations and bookmarks to
  finish restoring. ([#617](https://github.com/genome-spy/genome-spy/pull/617)) [@tuner](https://github.com/tuner)

- **Core:** Match GPU rule dash caps to SVG: round and square caps now apply to every dash,
  including zero-length dashes. Outside borders follow the resulting silhouette,
  and cap extensions can close small gaps without changing centerline dash lengths. ([#658](https://github.com/genome-spy/genome-spy/pull/658)) [@tuner](https://github.com/tuner)

- **App:** Hide directories without JSON specs in the App dev server's main listing, including
  directory trees that contain only other file types. ([`215a057`](https://github.com/genome-spy/genome-spy/commit/215a057ea5c1ed1aa2962bdebd454365bb2ca3a3)) [@tuner](https://github.com/tuner)

- **Core:** Hide scrollbars when their content fits inside the viewport, reducing visual
  distraction and making it clearer when scrolling is available. Scrollbars
  reappear with their existing appearance when content overflows, including after
  zooming or resizing. ([`8459b03`](https://github.com/genome-spy/genome-spy/commit/8459b03585b20fcb840cf2bc732479375a45198e)) [@tuner](https://github.com/tuner)

- **Core:** Infer the row-ID encoding needed by point-selection conditions on marks with
  picking disabled. Coordinated highlighting through shared outer selections no
  longer requires an explicit `uniqueId` encoding on each consuming mark. ([`007d593`](https://github.com/genome-spy/genome-spy/commit/007d593020e40155e6db0cf6a6230b89152485d7)) [@tuner](https://github.com/tuner)

- **Core:** Allow computed parameters to reference a view's automatic `width` and `height`
  during initialization. Aliases now track layout changes correctly, while explicit
  parameters with these names retain precedence. ([`bdf3bcc`](https://github.com/genome-spy/genome-spy/commit/bdf3bcc08914c6f86e43d4e129690ab9ac26823f)) [@tuner](https://github.com/tuner)

- **Core:** Reserve enough width for every column in vertical categorical legends. Legends
  with multiple columns no longer clip later labels or overlap the plot because
  only one column's width was allocated. ([#591](https://github.com/genome-spy/genome-spy/pull/591)) [@okunator](https://github.com/okunator)

- **Core:** Preserve point fills beneath translucent and invisible inward strokes in SVG
  exports and Canvas2D rendering. Opaque strokes retain their existing rendering
  path, and stroke outlines keep their existing geometry. ([`d983873`](https://github.com/genome-spy/genome-spy/commit/d983873abaa5e21b8b7eb35e55221a6e9a19f3da)) [@tuner](https://github.com/tuner)

- **Core:** Allow expression-valued ordinal numeric ranges with more than four categories
  in WebGL. Interactive opacity scales can update through the existing range
  texture without the numeric-vector limit used by continuous scales. ([#606](https://github.com/genome-spy/genome-spy/pull/606)) [@okunator](https://github.com/okunator)

- **Core:** Fix ordinal color schemes rendering black when their categories are inferred
  from data. Scheme colors now update when the number of categories changes. ([`0cf15c4`](https://github.com/genome-spy/genome-spy/commit/0cf15c46866119ae89aaeb75d3299607de5ebbb8)) [@tuner](https://github.com/tuner)

- **Core:** Restore hover highlighting and single-point selection in views that share a
  selection through `push: "outer"`, including after the selection is replaced or
  cleared through the embedding API. Hover highlighting now follows the pointer
  between marks without the previous view clearing the new highlight. ([`4788c08`](https://github.com/genome-spy/genome-spy/commit/4788c08b3b6b8c858eec87e689ab897cb0ffd690)) [@tuner](https://github.com/tuner)

- **Core:** Format band coverage as a numeric shader literal so malformed specs cannot inject source into generated WebGL shaders. ([`608b6c2`](https://github.com/genome-spy/genome-spy/commit/608b6c254d2c1a15c1d376c48b4479141efdc626)) [@tuner](https://github.com/tuner)

- **Core:** Preserve shared scale instances when views are inserted or removed and the scale
  type stays unchanged. Retained annotations continue to pan, zoom, and reveal
  details alongside dynamically added sample tracks. ([#633](https://github.com/genome-spy/genome-spy/pull/633)) [@tuner](https://github.com/tuner)

- **Core:** Serialize `linearizeGenomicCoordinate` offsets before embedding them in its
  specialized setter. Malformed values remain data instead of being interpreted
  as executable code, with no additional work in the per-row path. ([`8389096`](https://github.com/genome-spy/genome-spy/commit/83890960e0a955fff48fd7c76c8703d496c82546)) [@tuner](https://github.com/tuner)

- **Core:** Keep a shared ruler cursor active when the pointer moves directly between plots
  that push to the same parameter. Leaving the previous plot no longer clears the
  coordinate just published by the new plot. ([#600](https://github.com/genome-spy/genome-spy/pull/600)) [@tuner](https://github.com/tuner)

- **Core:** Honor alpha in CSS colors, including `transparent`, for GPU paint values and color
  scale ranges. Point fill geometry and line-only shape fallback now account for
  transparent strokes consistently across renderers. ([#632](https://github.com/genome-spy/genome-spy/pull/632)) [@tuner](https://github.com/tuner)

- **Core:** Centered WebGL arrow strokes now blend over the underlying fill correctly. ([#630](https://github.com/genome-spy/genome-spy/pull/630)) [@okunator](https://github.com/okunator)

- **Core:** Release WebGL contexts when charts are finalized so replacing charts does not
  unnecessarily exhaust the browser's context limit. Report context loss during
  shader initialization clearly, and preserve compilation and linking failures
  when the browser supplies no diagnostic text. ([#638](https://github.com/genome-spy/genome-spy/pull/638)) [@okunator](https://github.com/okunator)

- **Core:** Correct WebGL point fill and stroke blending for centered and inward borders,
  including translucent strokes and subpixel edges. Preserve line-only `x` and `+`
  shape widths, fill fallback, and picking behavior. ([#624](https://github.com/genome-spy/genome-spy/pull/624)) [@okunator](https://github.com/okunator)

- **Core:** Preserve rectangle fills beneath transparent and translucent strokes in WebGL, including hatch patterns. Keep minimum-size fading and view opacity consistent across the combined fill and stroke. ([#622](https://github.com/genome-spy/genome-spy/pull/622)) [@okunator](https://github.com/okunator)

- **Core:** Keep text labels aligned with leader lines and other marks when zooming or
  filtering changes the visible labels. Fix a WebGL buffer allocation error that
  could reject text updates and leave old label positions on screen. ([`1bf9535`](https://github.com/genome-spy/genome-spy/commit/1bf9535058a17e06c94eb23265f14e33862bef5f)) [@tuner](https://github.com/tuner)

## [1.2.0](https://github.com/genome-spy/genome-spy/compare/v1.1.1...v1.2.0) (2026-10-20)

### New features

- **Core:** Run an explicit `formula`, `filter`, `sample`, `aggregate`, or `window` pipeline
  on viewport or interval-brush records with `ViewHandle.data.transform()`. Analysis
  uses an isolated flow and leaves the visualization unchanged. Input overflow
  rejects before calculation; output limits apply after the complete pipeline.
  Designed primarily for agentic use, it lets agents query loaded data and receive
  summaries or selected records without loading the full raw dataset into their context.
  A generated request schema is available as `@genome-spy/core/transform-data-schema.json`.

  Record readback is grouped under `ViewHandle.data` alongside analysis. Replace
  `view.readData(options)` with `view.data.read(options)` when using the readback
  API added since the last release. Dataset updates remain under `view.datasets`. ([#578](https://github.com/genome-spy/genome-spy/pull/578)) [@okunator](https://github.com/okunator)

- **Core:** Fit viewport-derived scale domains to complete links or intervals with
  `domain: { "source": "viewport", "mode": "contain" }`. The clustered heatmap
  example uses this option with scale padding to expand local dendrogram branches
  while keeping them clear of panel edges when zooming and panning the matrix.
  The default intersection behavior is unchanged. ([#574](https://github.com/genome-spy/genome-spy/pull/574)) [@tuner](https://github.com/tuner)

- **App, Core:** Add opt-in cooperative wheel behavior to Core and App embeds so ordinary wheel
  input scrolls the page or an overflowing view, while Ctrl+wheel retains chart
  navigation and authored wheel selections. Viewport and sample scrolling applies
  wheel deltas directly without added inertia and passes further scrolling outward
  at boundaries. Embedding applications provide their own Ctrl-zoom hints. ([#590](https://github.com/genome-spy/genome-spy/pull/590)) [@tuner](https://github.com/tuner)

- **Core:** Inspect eager URL and lazy data-loading outcomes through the embed API's new
  `dataLoading.getSnapshot()` and `dataLoading.subscribe()` methods. Embedders can
  detect failed sources without reading the visualization or browser console.
  Shared sources retain their status until disposal, and successful sources no
  longer hide another source's error. The optional `getSpecOrigin` embed option
  links loading outcomes to data definitions in a specification.
  Processing failures include buffered transforms and final data publication.

  `awaitVisibleLazyData()` waits for publication to finish and rejects when a required
  source fails, including a failure already recorded before the wait, so automated
  validation and capture can finish promptly without retrying failed requests.
  Tracks hidden by their own visibility or an ancestor do not participate.

  Playground now underlines failed data declarations and shows the loading error
  on hover. Confirmed requests to a single URL highlight that URL; processing and
  ambiguous lazy-source failures highlight the enclosing data configuration.
  Diagnostics follow formatting changes and clear when the source succeeds or
  the specification changes. ([#557](https://github.com/genome-spy/genome-spy/pull/557)) [@tuner](https://github.com/tuner)

- **Core:** Add support for dendrograms aligned with heatmap rows or columns while keeping
  index scales discrete. Leaves stay aligned and branches remain connected during
  zooming, panning, and resizing.

  The new `dendrogram` transform lays out precomputed node tables using explicit
  leaf indices and merge heights. It emits parent–child edges with integer anchors
  and relative offsets for rendering with a single link mark.

  The new `x2Offset` and `y2Offset` encoding channels independently displace
  secondary endpoints using the corresponding `xOffset` or `yOffset` scale.

  The reactive `bandstep()` expression helper returns the regular spacing between
  adjacent bands, including padding. `bandwidth()` returns the band size without
  that padding. Dendrogram offsets can follow row or column spacing during zooming
  and resizing, including scales with grouping gaps.

  Link marks now support `linkShape: "orthogonal"` with horizontal and vertical
  orientations across WebGL, WebGPU, Canvas, and SVG. Right-angle joins remain
  consistent across rendering and picking.

  Canvas and SVG now honor within-band placement on nested offset scales, so
  points align with their corresponding grouped bars.

  WebGPU link picking now honors `minPickingSize`, making thin links easier to
  select. ([#572](https://github.com/genome-spy/genome-spy/pull/572)) [@tuner](https://github.com/tuner)

- **Core:** Read all loaded transformed records, or those inside a viewport or named interval brush, with
  `ViewHandle.data.read({scope, limit})`. Bounds are applied before the record limit.
  Replace native point-selection membership by `encoding.key` tuples with
  `PointSelectionApi.setValue(keys)`, across mark types and existing conditional
  encodings. Existing point-selection reads and subscriptions are unchanged.

  Inherited point selections assign record identities to data views without enabling
  picking or adding selection-only identity work to generated guides. ([#576](https://github.com/genome-spy/genome-spy/pull/576)) [@okunator](https://github.com/okunator)

- **App, Core:** Add `surround` composition for annotated heatmaps, UpSet plots, and other
  layouts with aligned marginal panels. Panels share the central plot's
  corresponding x or y scale and can have surrounding panels of their own.
  Central plots align in concats, with fixed or growing surrounding panels reserved as overhang. ([#577](https://github.com/genome-spy/genome-spy/pull/577)) [@tuner](https://github.com/tuner)

- **Playground:** The Playground now links loaded examples to the documentation pages that use
  them, opening the relevant section when needed. Links remain available while
  editing and after reloading the page. This bar replaces the base URL notice;
  relative data and import URLs continue to resolve against the loaded example's
  base URL. ([`de13048`](https://github.com/genome-spy/genome-spy/commit/de1304874a52c190f1862ca75765fdebbf034513)) [@tuner](https://github.com/tuner)

- **App, Core, Embed Examples:** Add opt-in light and dark mode support for the default theme and tooltips through
  CSS `color-scheme`, with customizable colors using `--genome-spy-*` properties.
  Appearance changes update existing visualizations while preserving zoom,
  selections, and the transparent canvas background. ([#588](https://github.com/genome-spy/genome-spy/pull/588)) [@tuner](https://github.com/tuner)

- **App, Core:** Add `facet` composition to Core and App specifications to repeat a plot by
  category in rows or columns, or wrap a single-field facet into a grid. Facets share
  scales, outer axes, and legends, with configurable headers, smooth scrolling,
  picking, tooltips, and shared pan/zoom. Explicit category domains keep empty tracks navigable.
  Child transforms run independently for each category.

  See the [facet guide](https://genomespy.app/docs/grammar/facet/) for examples. ([#560](https://github.com/genome-spy/genome-spy/pull/560)) [@tuner](https://github.com/tuner)

- **Core:** Adds fixed-size grouping gaps to index and locus scales with `gapPositions` and
  `gapWidth`, including chromosome gaps and matching axis domain lines. Adds the
  `scaleGroups` data source for group guides and outlines, plus mark-local `clamp`
  for either or both axes.

  Improves fragment shader stability by always clamping long rules. This fixes
  visual artifacts in the synteny example when zooming in very close. ([#566](https://github.com/genome-spy/genome-spy/pull/566)) [@tuner](https://github.com/tuner)

- **Core, Playground:** Playground now underlines declarations responsible for missing encoding fields,
  missing static top-level `datum` fields, invalid expressions and interaction
  filters, invalid or duplicate parameter names, missing `push: "outer"` targets,
  and transform construction failures such as invalid regular expressions,
  alongside the existing data-loading diagnostics. Highlights follow formatting
  and disappear when the specification is corrected.
  Missing fields with spaces, punctuation, or escaped property names now report
  errors instead of silently producing empty plots.
  Missing flat fields in transform properties also highlight the affected property
  or array entry, including grouping, sorting, and lookup fields.

  Error displays and console reports include available specification locations.
  Playground shows the message and specification path in an error card with a
  "Show in editor" action. Data-loading failures retain their local indicators with
  added location context.

  Missing flat fields in encodings, transforms, and expressions now report an error
  on any processed row, including expression references inside guards and
  conditional branches. Ensure these fields are present in the input data or
  produced by an earlier transform. For optional values, include
  `null` (or `undefined` in JavaScript-provided data); use `isValid` when `null`
  should count as missing. Computed keys and nested properties retain their existing
  behavior.

  Embedding applications can use the `getSpecOrigin` option and
  `getSpecErrorLocation(error)` helper to connect errors to declarations in an
  editor or generated specification. This supports editor diagnostics and feedback
  for LLM agents that revise specifications. Data-loading reports include
  `errorLocation` when a processing failure identifies an encoding, expression, or
  transform, so embedders can point users to the declaration that needs correcting
  instead of the data URL. ([#558](https://github.com/genome-spy/genome-spy/pull/558)) [@tuner](https://github.com/tuner)

### Improvements

- **Core:** Reduce the retained memory used by unique-ID indexes and speed up their
  construction, improving loading and data updates for large datasets. Lookups
  preserve current collector ordering and support IDs beyond the 32-bit range.
  Speed up numeric array sorting while preserving ordinary-array results and
  safe-integer precision. ([#570](https://github.com/genome-spy/genome-spy/pull/570)) [@tuner](https://github.com/tuner)

### Fixes

- **Core:** Keep Core and App error messages readable and centered in the viewport when
  embedding into the document body, including after startup failures. ([`4b23f16`](https://github.com/genome-spy/genome-spy/commit/4b23f166c8c122fec2e7a270a093f6276b5db9fa)) [@tuner](https://github.com/tuner)

- **Core:** Render configured legend background fills and outlines, and apply legend padding
  inside their borders. Stacked and wrapped legends retain their visibility and
  layout behavior. ([#581](https://github.com/genome-spy/genome-spy/pull/581)) [@tuner](https://github.com/tuner)

- **Core:** Defer drawing triggered by resize or scheduled layout updates until startup
  preparation completes. This prevents startup from failing when generated legend
  or facet labels become ready before their fonts. ([`b5128d8`](https://github.com/genome-spy/genome-spy/commit/b5128d8e3c0870529f5b9232222644be66303eea)) [@tuner](https://github.com/tuner)

- **Core:** Fix WebGL charts with band rulers failing to load before the first pointer
  event when no initial cursor coordinate is supplied. Keep the ruler working
  as it appears and clears when the pointer enters and leaves the chart. ([#586](https://github.com/genome-spy/genome-spy/pull/586)) [@okunator](https://github.com/okunator)

- **Core:** Report invalid literal mark and encoding colors consistently across renderers
  instead of throwing an opaque WebGL error or silently drawing black points with
  Canvas. Playground highlights the offending color value, including inherited
  encodings and conditional values. ([`bfc07d1`](https://github.com/genome-spy/genome-spy/commit/bfc07d182e915e7abdd083f9a582ac83814c46ee)) [@tuner](https://github.com/tuner)

- **Core:** Keep data-loading errors visible when shared data on a root concatenation fails
  to load. Failed requests now show a loading error in the visualization instead
  of leaving empty plots without explanation. ([`835f932`](https://github.com/genome-spy/genome-spy/commit/835f93296f012217c071fdaeb75fe7889262a5f7)) [@tuner](https://github.com/tuner)

- **Core:** Fix Shift-clicking points when a point selection uses `push: "outer"` to share
  its value across views. Adding or removing points now reads the shared selection
  instead of throwing an error after an ordinary click. ([#579](https://github.com/genome-spy/genome-spy/pull/579)) [@okunator](https://github.com/okunator)

- **Core:** Allow tooltips and mark interactions on visible marks outside ordinary plot bounds when clipping is disabled. Keep logical facet-cell bounds checks and hover attached to the owning plot when views share data. ([#587](https://github.com/genome-spy/genome-spy/pull/587)) [@okunator](https://github.com/okunator)

## [1.1.1](https://github.com/genome-spy/genome-spy/compare/v1.1.0...v1.1.1) (2026-10-08)

### Fixes

- [`8039bf2`](https://github.com/genome-spy/genome-spy/commit/8039bf2b2f30fd516798c676d633ceebc1e3744c) Thanks [@tuner](https://github.com/tuner)! - Keep the Playground's Renderer and More menus beneath their buttons from the
  first frame, preventing a brief flash in the top-left corner. CSS anchor
  positioning follows the buttons and adjusts alignment to keep menus on screen.

- [`b578ad5`](https://github.com/genome-spy/genome-spy/commit/b578ad523d094544747cb7becbb851d0e29f1309) Thanks [@tuner](https://github.com/tuner)! - Keep locus axis ticks, labels, and grid lines within the visible range when
  zoomed in closely. Tick visibility now follows base centers, including for
  explicit index and locus axis values, so visible edge ticks are retained and
  ticks beyond the viewport are removed.

- [`8039bf2`](https://github.com/genome-spy/genome-spy/commit/8039bf2b2f30fd516798c676d633ceebc1e3744c) Thanks [@tuner](https://github.com/tuner)! - Reclaim editor space with a collapsible Files dock in the Playground. Files starts closed, with an “Add data files” edge button for showing and hiding it, while input bindings stay visible. The dock initially opens 400 px wide or 300 px high. Missing datasets reveal the dock and upload prompt automatically, including when another example requires the same missing file, and switching layouts preserves the dock size and visibility. Dock resizing can give Files most of the workspace while retaining a small usable editor and scrolling input bindings.
  
  The right-edge button label reads from top to bottom with an upright icon and balanced padding inside the rail.

- [`a7f5a5d`](https://github.com/genome-spy/genome-spy/commit/a7f5a5dd9a39d706cce050d8e4db00c517793428) Thanks [@tuner](https://github.com/tuner)! - Give playground controls, tabs, example cards, and dialogs consistent system
  fonts, colors, and compact 4px corners. Preserve the blue toolbar and its title
  font, and leave the Inspector appearance unchanged. File tabs now support
  keyboard navigation.

- [`8039bf2`](https://github.com/genome-spy/genome-spy/commit/8039bf2b2f30fd516798c676d633ceebc1e3744c) Thanks [@tuner](https://github.com/tuner)! - Explain the Docs, Core, and App sections in the Playground example browser.
  Distinguish documentation examples from tests and experiments, and clarify that
  App examples cannot be viewed in the Playground.

- [`677d80b`](https://github.com/genome-spy/genome-spy/commit/677d80bc11f1c5aa6a7d31cd3e8bae0c2dd282f8) Thanks [@tuner](https://github.com/tuner)! - Add missing previews for eight Docs/Core examples and all seven App examples
  in the Playground gallery.

- [`9f3bc5e`](https://github.com/genome-spy/genome-spy/commit/9f3bc5e5f00f06ee7052ed479b50fdf06bfd2958) Thanks [@tuner](https://github.com/tuner)! - Keep split panel resize handles beneath the Examples gallery so they no longer
  highlight or intercept the pointer while browsing examples.

- [`8bc6275`](https://github.com/genome-spy/genome-spy/commit/8bc6275066d3bdf84f21b5a08ccc8bdf280932be) Thanks [@tuner](https://github.com/tuner)! - Fix renderer switching freezing the playground for visualizations whose scale
  domains reference another scale, such as the sashimi plot example. Replacing or
  removing these visualizations no longer produces an "Unknown scale channel"
  error during cleanup.

- [`27fefbd`](https://github.com/genome-spy/genome-spy/commit/27fefbd7f2d107d5008ff558c4d80b6f784c2fb4) Thanks [@tuner](https://github.com/tuner)! - Keep Playground split panels responsive after dragging their divider. Resizing
  the browser preserves the chosen pane proportions in both layouts, without
  leaving unused space or pushing content outside the window.

- [`fcad1ad`](https://github.com/genome-spy/genome-spy/commit/fcad1ad5c2f4e88082596b6d6f302f225d52cdf0) Thanks [@tuner](https://github.com/tuner)! - Keep the playground's Examples button accessible on narrow screens by moving
  secondary toolbar controls into a More menu and truncating the title when space
  is limited. The menu preserves access to layout, formatting, image export,
  renderer selection, Inspector, documentation, and releases.

- [#556](https://github.com/genome-spy/genome-spy/pull/556) [`b7dcc90`](https://github.com/genome-spy/genome-spy/commit/b7dcc906ed495c67bc5073eeb05244f9f68837a8) Thanks [@tuner](https://github.com/tuner)! - WebGL rendering errors, such as invalid colors in a color scheme, now appear in
  the visualization's error box, including in the playground. Errors from
  interactive parameter and data updates, including debounced updates, are also
  displayed. Embedded visualizations report these errors through `onError` when
  provided.
  
  Failed `embed()` calls now reject with the original setup error. Documentation
  examples and React embeds display setup errors only once.

- [`c9803b8`](https://github.com/genome-spy/genome-spy/commit/c9803b8ff9351d7bb20243276f063c08e539e9f6) Thanks [@tuner](https://github.com/tuner)! - Improve thin link and arc rendering in Canvas and exported SVG by clamping
  stroke widths and reducing opacity to preserve their visual weight. Canvas
  uses one physical pixel; SVG assumes a device pixel ratio of 2 and uses a
  minimum width of 0.5 CSS pixels.

- [`5ef07e4`](https://github.com/genome-spy/genome-spy/commit/5ef07e41c68077e3bcfcf28e70991319f21bdc29) Thanks [@tuner](https://github.com/tuner)! - Fix WebGL initialization errors on affected Mali GPUs, including the Pixel 9a,
  by supplying trailing uniform-buffer padding expected by TWGL.

## [1.1.0](https://github.com/genome-spy/genome-spy/compare/v1.0.0...v1.1.0) (2026-10-07)

### New features

- [#552](https://github.com/genome-spy/genome-spy/pull/552) [`207a33d`](https://github.com/genome-spy/genome-spy/commit/207a33dcec890b5d50fea539e6e09772e22a470c) Thanks [@zorgster](https://github.com/zorgster)! - The BAM lazy data source now supports a `tags` option for exposing SAM auxiliary
  tags in encodings, filters, and tooltips. This makes it possible to visualize
  haplotype assignments, cell barcodes, and other annotations stored in BAM records.

  For example, adding `"tags": ["HP", "CB"]` to a BAM source definition exposes
  `tag_HP` and `tag_CB` fields on each read. A field has the value `undefined` when
  the read lacks the requested tag.

- [#555](https://github.com/genome-spy/genome-spy/pull/555) [`9e8a8d9`](https://github.com/genome-spy/genome-spy/commit/9e8a8d905bb0f21c6bf2f8a721c96e432e95b8b6) Thanks [@zorgster](https://github.com/zorgster)! - Scrollable views can now be scrolled by dragging, vertically or horizontally. In a view with `viewportHeight` or `viewportWidth`, dragging scrolls its content with the same momentum as panning, instead of requiring the scrollbar.
  Panning zoomable scales, such as genomic coordinates, works as before; dragging only scrolls along axes that are not zoomable.

  When a drag can scroll, it follows its main direction after the first few pixels, so scrolling a tall view does not also pan it sideways.

### Fixes

- [`25a371b`](https://github.com/genome-spy/genome-spy/commit/25a371bde98ed97d57450f2a08ae07c6612ae502) Thanks [@tuner](https://github.com/tuner)! - Fix loading failures in GFF3, VCF, and Tabix TSV lazy data sources caused by
  incompatible decompression dependencies. Preserve the existing `addChrPrefix`
  behavior, including custom prefixes, without requiring changes to visualization
  specifications.

## [1.0.0](https://github.com/genome-spy/genome-spy/compare/v0.90.0...v1.0.0) (2026-10-01)

**Note:** Version bump only for package root

## [0.90.0](https://github.com/genome-spy/genome-spy/compare/v0.89.0...v0.90.0) (2026-10-01)

### Bug Fixes

* **app:** avoid reloading sample tracks when sorting ([70c88c6](https://github.com/genome-spy/genome-spy/commit/70c88c6fd44aed15abb3f555e6152a2d5d8f5327)) by @tuner
* **core:** allow one-base locus ticks at close zoom ([42da653](https://github.com/genome-spy/genome-spy/commit/42da653911119610c5a31ac413536e7d63f08fca)) by @tuner
* **core:** refresh axis labels when scale formatting changes ([ec5da05](https://github.com/genome-spy/genome-spy/commit/ec5da057c5e00894d49c917ad648d6db56c8d854)) by @tuner

### Features

* **app:** make menus and view settings accessible ([#547](https://github.com/genome-spy/genome-spy/issues/547)) ([72eded3](https://github.com/genome-spy/genome-spy/commit/72eded38dc064772609f752e3f77d1ba43ade01d)) by @tuner
* **core:** add adjustable displace2d animation half-life ([fe97c84](https://github.com/genome-spy/genome-spy/commit/fe97c8442399ca78c3e73b1bf9826db6b5ca2e4f)) by @tuner
* **docs:** link curated examples to Python gallery ([afab7aa](https://github.com/genome-spy/genome-spy/commit/afab7aa884e314deadc7c3da48b79eaffd60852d)) by @tuner

## [0.89.0](https://github.com/genome-spy/genome-spy/compare/v0.88.1...v0.89.0) (2026-09-25)

### Bug Fixes

* **core:** align interval predicates with half-open brushes ([6b678ee](https://github.com/genome-spy/genome-spy/commit/6b678eea19d782984d3347dca27baaccb73bc774)) by @tuner
* **core:** clip interval brushes along selected axes ([a0933bc](https://github.com/genome-spy/genome-spy/commit/a0933bcc64b50b38d1a6448130ded99eab258af2)) by @tuner
* **core:** defer text expression subscriptions until scales are initialized ([c346d9e](https://github.com/genome-spy/genome-spy/commit/c346d9ef883cc38c6b84df6af6489341f7f4443e)) by @tuner
* **core:** keep axis marks on explicitly declared scales ([2943636](https://github.com/genome-spy/genome-spy/commit/29436366cbfdad1e46d174ccee1132954feb9b35)) by @tuner
* **core:** rebuild drawing commands after physical canvas resize ([#542](https://github.com/genome-spy/genome-spy/issues/542)) ([7d3702c](https://github.com/genome-spy/genome-spy/commit/7d3702ca90e5f9f8129a5242fef61db2e5e5131f)) by @okunator
* **core:** refresh glyph geometry for reactive text values ([42e6e05](https://github.com/genome-spy/genome-spy/commit/42e6e054c3e6b263c7cac5c300f15182dbbe1475)) by @tuner
* **core:** require explicit axes for view-level scales ([0f20cdf](https://github.com/genome-spy/genome-spy/commit/0f20cdf8e9fbaa3c2d0c49ca60857c968b579806)) by @tuner
* **core:** snap index brush edges at band centers ([0a25f15](https://github.com/genome-spy/genome-spy/commit/0a25f1541fdaef7ddba3cc7cfb1c24f48be6f5a3)) by @tuner

### Features

* add versioned schema workflow ([#539](https://github.com/genome-spy/genome-spy/issues/539)) ([8878a3b](https://github.com/genome-spy/genome-spy/commit/8878a3b468bd8746f58d9341b30639fc9f944209)) by @tuner
* **core:** add bidirectional arrow support ([#535](https://github.com/genome-spy/genome-spy/issues/535)) ([6a6b28a](https://github.com/genome-spy/genome-spy/commit/6a6b28a402818c9c9d59cc425262928586d44b28)) by @tuner
* **core:** add progressive two-dimensional displacement ([#497](https://github.com/genome-spy/genome-spy/issues/497)) ([e7ce877](https://github.com/genome-spy/genome-spy/commit/e7ce877330911f47d551fb93f5237d0c4a8887b1)) by @okunator
* **core:** compose selection predicates and project interval endpoints ([#543](https://github.com/genome-spy/genome-spy/issues/543)) ([a40bc23](https://github.com/genome-spy/genome-spy/commit/a40bc23794cf16ae7b95a43304638c45b23ffc8f)) by @tuner
* **core:** debounce expression parameters ([302fe9b](https://github.com/genome-spy/genome-spy/commit/302fe9bd13cdf60affdbbfdd9a3da7eb31d75100)) by @tuner
* **core:** debounce reactive transform replay ([#540](https://github.com/genome-spy/genome-spy/issues/540)) ([66b884c](https://github.com/genome-spy/genome-spy/commit/66b884c102fd9b05f484ef1aeadc3b0cc53698b7)) by @tuner
* **core:** expose tickStep in expressions ([ffac8af](https://github.com/genome-spy/genome-spy/commit/ffac8af0cb5098c0ec49916587b0afe46f2de833)) by @tuner
* **webgpu:** add GPU path and outline font rendering ([#533](https://github.com/genome-spy/genome-spy/issues/533)) ([f4a44d6](https://github.com/genome-spy/genome-spy/commit/f4a44d60eb23d00b75867eb752ee24e898716a45)) by @tuner

### Performance Improvements

* **core:** snapshot expression parameters per batch ([7a69618](https://github.com/genome-spy/genome-spy/commit/7a69618669bb88fde2cb9b488d0eba0cbd9074b5)), closes [#541](https://github.com/genome-spy/genome-spy/issues/541) by @tuner

## [0.88.1](https://github.com/genome-spy/genome-spy/compare/v0.88.0...v0.88.1) (2026-09-16)

### Bug Fixes

* **core:** preserve conditional order in production shaders ([e57e870](https://github.com/genome-spy/genome-spy/commit/e57e87076c20a53b1f52494a4815af0156e655de)) by @
* **playground:** improve search metadata ([b5bd566](https://github.com/genome-spy/genome-spy/commit/b5bd566e64434156699a606dbfdcbc0ac27acaa9)) by @tuner

## [0.88.0](https://github.com/genome-spy/genome-spy/compare/v0.87.0...v0.88.0) (2026-09-15)

### Bug Fixes

* **core:** avoid excessive axis label precision during initial layout ([17e2a28](https://github.com/genome-spy/genome-spy/commit/17e2a2872d07a1f8a86a1efaf95263a98565ed01)) by @tuner
* **core:** register view-level scale names ([44c3929](https://github.com/genome-spy/genome-spy/commit/44c392933263a5bd189aabdcf01559ddc84cbfc6)) by @tuner
* **core:** tolerate fractional-DPR track alignment ([491e632](https://github.com/genome-spy/genome-spy/commit/491e632a0533d6bb551246b09cb8bdfb7c860ef2)) by @tuner

### Features

* **core:** expose reactive zoom levels to expressions ([#530](https://github.com/genome-spy/genome-spy/issues/530)) ([fde79f7](https://github.com/genome-spy/genome-spy/commit/fde79f79c7773612c2b256c0c5310d564b2f6c7e)) by @tuner
* **embed-examples:** reorganize examples and publish live docs ([b14c2b3](https://github.com/genome-spy/genome-spy/commit/b14c2b347303f95721b7488b0c76953786b80011)) by @tuner
* **embed:** add scoped interaction and selection integrations ([#525](https://github.com/genome-spy/genome-spy/issues/525)) ([e4bfd0e](https://github.com/genome-spy/genome-spy/commit/e4bfd0eb158c043010c2b6271fb9248babd886f5)) by @tuner
* support conditional draw order and foreground arc rendering ([#521](https://github.com/genome-spy/genome-spy/issues/521)) ([ffa0b07](https://github.com/genome-spy/genome-spy/commit/ffa0b07ffa5307f596ad9dac2a261a077e08d9ff)) by @tuner
* support selection unions in conditional encodings ([#520](https://github.com/genome-spy/genome-spy/issues/520)) ([a71a15f](https://github.com/genome-spy/genome-spy/commit/a71a15f8db39b89590af4e26fbb40f3c09ed6d65)) by @tuner

## [0.87.0](https://github.com/genome-spy/genome-spy/compare/v0.86.0...v0.87.0) (2026-09-08)

### Bug Fixes

* **core:** align rulers with nested plot coordinates ([5b7b0b7](https://github.com/genome-spy/genome-spy/commit/5b7b0b79d1bf594dff8842604d117e2e75c1c580)) by @tuner
* **core:** initialize scale-dependent parameters before scale expression binding ([b0e7143](https://github.com/genome-spy/genome-spy/commit/b0e7143973400e41ebd4a9ede7c6c0a1f7c58909)), closes [#505](https://github.com/genome-spy/genome-spy/issues/505) by @tuner
* **core:** stabilize equal-score top-k selection ([d7b6a6e](https://github.com/genome-spy/genome-spy/commit/d7b6a6e98356cf759ac672675c224550da84f424)) by @tuner
* **core:** support independent legend symbol styling ([2b9cd1a](https://github.com/genome-spy/genome-spy/commit/2b9cd1af7c5713f71a6ecfb73526e467d4dc12f5)), closes [#506](https://github.com/genome-spy/genome-spy/issues/506) by @tuner
* support dome fading across rendering backends ([47cd5de](https://github.com/genome-spy/genome-spy/commit/47cd5de6d3fc96359cd0342e7c56aacb22784eff)), closes [#502](https://github.com/genome-spy/genome-spy/issues/502) by @tuner

### Features

* **core:** add GenomeSpy favicon link control ([fe8e235](https://github.com/genome-spy/genome-spy/commit/fe8e2356c1d9518ab2bdf466d86366a1205752d0)) by @tuner
* **core:** add reactive ruler styling and tracking control ([1d2ebd5](https://github.com/genome-spy/genome-spy/commit/1d2ebd5adb415719f3efe630a87c739b8748528c)), closes [#504](https://github.com/genome-spy/genome-spy/issues/504) by @tuner
* **core:** add track annotations and container-wide brushing ([#518](https://github.com/genome-spy/genome-spy/issues/518)) ([680422c](https://github.com/genome-spy/genome-spy/commit/680422cd27004b87524d217ad8e5bb823af467ad)) by @tuner

## [0.86.0](https://github.com/genome-spy/genome-spy/compare/v0.85.0...v0.86.0) (2026-09-03)

* fix(core)!: scope scale parameters to their resolution (#482) ([78534a7](https://github.com/genome-spy/genome-spy/commit/78534a72bf73a1d2121d70897573ee5a57531839)), closes [#482](https://github.com/genome-spy/genome-spy/issues/482) [#471](https://github.com/genome-spy/genome-spy/issues/471) by @tuner

### Bug Fixes

* **core:** align rulers with plots in nested concats ([a31fb6c](https://github.com/genome-spy/genome-spy/commit/a31fb6cb7fbc7513b63f9441dcc736174e2b1f22)) by @tuner
* **core:** avoid repeated indexed axis length scans ([74ff769](https://github.com/genome-spy/genome-spy/commit/74ff769e37ec95144a9dccf169f4e9242932c875)) by @tuner
* **core:** default zoomable marks to xy clipping ([#499](https://github.com/genome-spy/genome-spy/issues/499)) ([4c865c7](https://github.com/genome-spy/genome-spy/commit/4c865c7c6457ec713b9b5d353296450ed06842f7)) by @tuner
* **core:** honor scale assembly in configured locus domains ([#500](https://github.com/genome-spy/genome-spy/issues/500)) ([aa1c4ff](https://github.com/genome-spy/genome-spy/commit/aa1c4ff0149fba0d6370996049cee8ead601e556)) by @okunator
* **core:** preserve heatmap cells with coincident index endpoints ([6badab7](https://github.com/genome-spy/genome-spy/commit/6badab704b69389d022f36d188d3c1eb99eb56bd)) by @tuner
* **core:** preserve singleton scale expression scopes ([80e9e67](https://github.com/genome-spy/genome-spy/commit/80e9e67ad30090570d46d972231e4e1e251a3cbc)), closes [#413](https://github.com/genome-spy/genome-spy/issues/413) by @tuner
* **core:** regenerate ruler example thumbnails ([2cfd800](https://github.com/genome-spy/genome-spy/commit/2cfd8007f8a4a2054532644cf9371837ab742867)) by @tuner
* **core:** render rect drop shadows in Canvas ([1b0dad4](https://github.com/genome-spy/genome-spy/commit/1b0dad43079cb7ffccce117f5f2b861e7b1a4fbb)) by @tuner
* **core:** resolve complete MSAA PNG exports ([4d6af59](https://github.com/genome-spy/genome-spy/commit/4d6af597039e7f2f2d302a071d2d25989a317198)) by @tuner
* **core:** restore Tabix chromosome renaming ([acdcf0e](https://github.com/genome-spy/genome-spy/commit/acdcf0ee404f05056e03fdf02050e73d7b26e168)) by @tuner
* **core:** satisfy interaction dispatcher test types ([660af65](https://github.com/genome-spy/genome-spy/commit/660af65e9f842d0caf17e885f8c944e79abb249b)) by @tuner
* **core:** supply fallback font bitmap to WebGPU ([809e4dd](https://github.com/genome-spy/genome-spy/commit/809e4dd22069dfd1036bfecaf96880261d5daf11)) by @tuner
* **core:** unify WebGPU position scaling ([bbca03b](https://github.com/genome-spy/genome-spy/commit/bbca03b5176c28c42190fe28ab346bc2eb219898)), closes [hi#precision](https://github.com/hi/issues/precision) by @tuner
* **examples:** preserve x-only clipping in genomic examples ([6a3c889](https://github.com/genome-spy/genome-spy/commit/6a3c88988b4cb784a118cd62f6a2e8755bc5187e)) by @tuner
* **playground:** avoid racing embeds for missing uploads ([2f3959c](https://github.com/genome-spy/genome-spy/commit/2f3959c51c06df227720c26851b6d06018312a0a)) by @tuner
* **webgpu-renderer:** align WGSL scale mappings with d3 ([#489](https://github.com/genome-spy/genome-spy/issues/489)) ([2cca166](https://github.com/genome-spy/genome-spy/commit/2cca16671f42a6ea8b13106b64e34bde90d42725)) by @tuner

### Features

* add optional controls for embedded visualizations ([654de1b](https://github.com/genome-spy/genome-spy/commit/654de1b0561e179b623cd8a513b021d9e6f90525)) by @tuner
* **core:** add software picking to Canvas renderer ([#487](https://github.com/genome-spy/genome-spy/issues/487)) ([01c05e2](https://github.com/genome-spy/genome-spy/commit/01c05e21ff93da7a516ce871ad0c68a6a699d804)) by @tuner
* **core:** make minimal renderers opt-in ([#485](https://github.com/genome-spy/genome-spy/issues/485)) ([ab890e2](https://github.com/genome-spy/genome-spy/commit/ab890e232c4db398fa6316a6fc3f3c54db30ee52)) by @tuner
* **playground:** add renderer selection with experimental WebGPU preview ([fea8da5](https://github.com/genome-spy/genome-spy/commit/fea8da50d4118949727620a266e42b97b43f9dc3)) by @tuner
* **webgpu:** add development-only WebGPU renderer ([#479](https://github.com/genome-spy/genome-spy/issues/479)) ([6538841](https://github.com/genome-spy/genome-spy/commit/6538841d9be276db7d3536dadf84644ae0ec9707)), closes [hi#zoom](https://github.com/hi/issues/zoom) [hi#cardinality](https://github.com/hi/issues/cardinality) [hi#count](https://github.com/hi/issues/count) [#362](https://github.com/genome-spy/genome-spy/issues/362) by @tuner
* **webgpu:** improve antialiasing, compositing, and raster export ([#498](https://github.com/genome-spy/genome-spy/issues/498)) ([ea2c7fc](https://github.com/genome-spy/genome-spy/commit/ea2c7fc68336846ad1f05997382b11f4da12d65c)) by @tuner

### Performance Improvements

* **core:** avoid empty graph flush microtasks ([4bb6ec2](https://github.com/genome-spy/genome-spy/commit/4bb6ec2a01f61c428b4de003b12217275b866717)) by @tuner
* **core:** index zoomable x ranges across renderers ([#496](https://github.com/genome-spy/genome-spy/issues/496)) ([6620225](https://github.com/genome-spy/genome-spy/commit/6620225324ff40f17795e2ec57fdd41c6c2e6128)) by @tuner
* **core:** load fallback font bitmap with WebGL ([f92e068](https://github.com/genome-spy/genome-spy/commit/f92e0686e5fb9916258dac803089d0ffe0b9d468)) by @tuner
* **core:** materialize mark properties ([476ee62](https://github.com/genome-spy/genome-spy/commit/476ee623a528c1e965b4f593614393d7b2603f0d)) by @tuner
* **core:** optimize Canvas interaction rendering ([#495](https://github.com/genome-spy/genome-spy/issues/495)) ([2263560](https://github.com/genome-spy/genome-spy/commit/2263560a9a21e33c67569c939720d2ae1104310b)) by @tuner
* **webgpu-renderer:** share equivalent program and font resources ([#494](https://github.com/genome-spy/genome-spy/issues/494)) ([cf50618](https://github.com/genome-spy/genome-spy/commit/cf50618c41bbbdd622a227618eab42382b814bfe)) by @tuner
* **webgpu:** improve render reuse, diagnostics, and Firefox compatibility ([#501](https://github.com/genome-spy/genome-spy/issues/501)) ([a7d0708](https://github.com/genome-spy/genome-spy/commit/a7d0708e73c1d169d952446286a8c4cd0f5b58c4)) by @tuner

### BREAKING CHANGES

* Scale ExprRefs now resolve parameters from their scale resolution owner.

* fix(core): reset removed scale ranges

Restore the scale type default when dynamic membership removes the last explicit range.
Preserve scheme and range-step configuration.

* fix(core): support range-less scales

Capture a default range only from scale implementations that expose a range function.

* fix(core): preflight scale member expressions

Validate every dirty resolution before applying a registration batch.
A later expression error can no longer expose transient scale state.

* chore(core): plan selection scope harmonization

Extend the scale ownership plan so selection-domain names follow the same lookup rule as ExprRefs.

* fix(core): keep range reset type-safe

Check the internal range-step property without widening the public Scale specification type.

* refactor(core)!: harmonize scale parameter scope

Resolve selection-domain names through the scale owner.
Retain interval-link behavior and feedback validation.
* Selection-domain parameters now resolve from the scale resolution owner.

* docs(core): unify reactive scale guidance

Present one owner-scoped lookup rule for ExprRefs and selection domains.
Keep specialized selection-link behavior in the same section.

* chore(core): complete selection scope milestone

Record the harmonized ownership contract.
Include final code, example, and documentation verification.

* docs(core): order selection domain guidance logically

Keep behavioral guidance with the selection-domain explanation.

Place the generated property reference last.

* docs(core): refine shared scale expression example

Improve the responsive example layout and give the embedded visualization enough room.

* chore(core): reconcile scale expression plans

Record the completed issue work and defer dynamic padding evaluation to a follow-up branch.

* chore(core): retire scale expression plans

Remove temporary planning artifacts after preserving their final dispositions in history.

* test(core): simplify scale expression coverage

Share repeated view fixtures and remove duplicate cases.

Preserve the scope and lifecycle behavior matrix.

## [0.85.0](https://github.com/genome-spy/genome-spy/compare/v0.84.0...v0.85.0) (2026-08-19)

### Bug Fixes

* **core:** align mixed legends by title placement ([d1f40fe](https://github.com/genome-spy/genome-spy/commit/d1f40fe62af95c503e213391c1f8403496d2b25b)) by @tuner
* **core:** clear hover selections across views ([6418f90](https://github.com/genome-spy/genome-spy/commit/6418f902c15d02bcee5fc8ff0e1a4969b6ebcb76)) by @tuner
* **core:** namespace tooltip CSS class ([8a241e6](https://github.com/genome-spy/genome-spy/commit/8a241e68488bf928b9496f3b71991dd7531ffafd)) by @tuner
* **core:** preserve filled WebGL point size ([31c9e1d](https://github.com/genome-spy/genome-spy/commit/31c9e1d062db0bcf9b387fccd430a8d7c747f944)) by @tuner
* **core:** prevent locus axis label overlaps ([#468](https://github.com/genome-spy/genome-spy/issues/468)) ([8bee115](https://github.com/genome-spy/genome-spy/commit/8bee115151f8fc6c387b1275f118350f8d51c99d)) by @tuner
* **core:** render titles on root grid views ([cb18671](https://github.com/genome-spy/genome-spy/commit/cb18671df196dd851b0a14619f0278a36f87da6a)) by @tuner
* **core:** support current Tabix chromosome mapping ([5b6e28a](https://github.com/genome-spy/genome-spy/commit/5b6e28af39d1c5669762fbc6167767a71e800f1d)) by @tuner
* **core:** use MSAA for PNG exports ([0c5f64d](https://github.com/genome-spy/genome-spy/commit/0c5f64dbf4049bfcc0cb3e28f72e7920050a0d48)) by @tuner
* normalize example descriptions ([4c081c7](https://github.com/genome-spy/genome-spy/commit/4c081c778487436ceb0e5147868fabb67a29cef0)) by @tuner
* **test:** remove expected Vitest console noise ([272c7ac](https://github.com/genome-spy/genome-spy/commit/272c7acee23e4c085644b19e59b6e258299aea72)) by @tuner

### Features

* **core:** add Canvas2D compatibility renderer ([#473](https://github.com/genome-spy/genome-spy/issues/473)) ([1c7a948](https://github.com/genome-spy/genome-spy/commit/1c7a9489184eb709a6f385471c531d44bbe7db45)) by @tuner
* **core:** autoscale domains to the visible viewport ([#472](https://github.com/genome-spy/genome-spy/issues/472)) ([8e57c69](https://github.com/genome-spy/genome-spy/commit/8e57c691e32885f3dc16c360afdca0a8ccd98735)) by @tuner
* **core:** prevent ordinary axis label overlaps ([#469](https://github.com/genome-spy/genome-spy/issues/469)) ([1d2b7b2](https://github.com/genome-spy/genome-spy/commit/1d2b7b2a6f59bf6960eef9c4d649cf51c7e72e43)) by @tuner
* **core:** support zindex for composition children ([6acdb98](https://github.com/genome-spy/genome-spy/commit/6acdb98854ea9a0fa29ce610fa32796d11b4d010)) by @tuner

### Performance Improvements

* **core:** defer BGZF decompressor loading ([8662082](https://github.com/genome-spy/genome-spy/commit/8662082d25e944b5926628b7d5462c60f4697922)) by @tuner

## [0.84.0](https://github.com/genome-spy/genome-spy/compare/v0.83.1...v0.84.0) (2026-08-11)

### Bug Fixes

* **app:** host summary legends in sample pane ([00cce57](https://github.com/genome-spy/genome-spy/commit/00cce5728d6eb527b626429bb0fee06a895706ee)) by @tuner
* **core:** align index scale padding with WebGL ([eb17342](https://github.com/genome-spy/genome-spy/commit/eb1734213c9254950b3332408be6be70db07f242)) by @tuner
* **core:** align quantize GPU colors with scale range ([21fec25](https://github.com/genome-spy/genome-spy/commit/21fec2556bf8d1d817a74c944de70ac67411255d)) by @tuner
* **core:** cull hidden sample facet rectangles ([885b7fc](https://github.com/genome-spy/genome-spy/commit/885b7fcb236c3a2bbac60d95594a3ebc08ff93c8)) by @tuner
* **core:** defer graphics updates until data is ready ([8c2c1d5](https://github.com/genome-spy/genome-spy/commit/8c2c1d5d939f0fa8054a9ab22a844c7317e62beb)) by @tuner
* **core:** ignore transparent lazy views ([08bcae6](https://github.com/genome-spy/genome-spy/commit/08bcae69e47131ffff885113f8f9c1d28a4df9d7)) by @tuner
* **core:** increase spacing between track legends ([2a670d4](https://github.com/genome-spy/genome-spy/commit/2a670d4fe40f4881ef8e44a40fd2db37a7c4990e)) by @tuner
* **core:** preserve zoom during lazy reloads ([7ded7ac](https://github.com/genome-spy/genome-spy/commit/7ded7aca68450ae31e0bca4f84dcb6530b9f6697)) by @tuner
* **core:** prevent stale domain transition commits ([72d4069](https://github.com/genome-spy/genome-spy/commit/72d406926e33ce70f638942acf17fe426668056b)) by @tuner
* **core:** publish lazy readiness after descriptor load ([c6aa872](https://github.com/genome-spy/genome-spy/commit/c6aa872a74bbba2e3b861f414ef2725890d9007a)) by @tuner

### Features

* add publication-quality SVG export ([#457](https://github.com/genome-spy/genome-spy/issues/457)) ([5efb1a3](https://github.com/genome-spy/genome-spy/commit/5efb1a3746decb0e1dbbcd4434147f62504093ba)) by @tuner
* **core:** add responsive legend wrapping ([#467](https://github.com/genome-spy/genome-spy/issues/467)) ([b4bb5c4](https://github.com/genome-spy/genome-spy/commit/b4bb5c4b98ca1694bd5fc125fbeba511a673249f)) by @tuner
* **core:** collect legends at composition layouts ([#465](https://github.com/genome-spy/genome-spy/issues/465)) ([162bca7](https://github.com/genome-spy/genome-spy/commit/162bca7d9b19232ef8d8c58fd39ef0263ef30fec)) by @tuner
* **core:** improve legend layout fidelity ([#466](https://github.com/genome-spy/genome-spy/issues/466)) ([002af2c](https://github.com/genome-spy/genome-spy/commit/002af2c8812edcbd952179c6c865052f9d8fdb85)) by @tuner
* **playground:** add bound input panel ([44bb962](https://github.com/genome-spy/genome-spy/commit/44bb96279d8600a4346cffc0fd58506a78150de3)) by @tuner
* **playground:** add image export dialog ([4df889f](https://github.com/genome-spy/genome-spy/commit/4df889f1754752949ce68556f78cf695e0855ede)) by @tuner
* **playground:** migrate editor to CodeMirror ([f8e7462](https://github.com/genome-spy/genome-spy/commit/f8e74625ada75932098b4723f2c4525fa4633d18)) by @tuner
* **playground:** redesign toolbar buttons ([2c7733c](https://github.com/genome-spy/genome-spy/commit/2c7733c8838ce4ab50f5c9ff4ac0a92c4d11f024)) by @tuner

## [0.83.1](https://github.com/genome-spy/genome-spy/compare/v0.83.0...v0.83.1) (2026-08-06)

### Bug Fixes

* **core:** avoid recursive initial domain notifications ([70c72b4](https://github.com/genome-spy/genome-spy/commit/70c72b49f52cc5c4392b9f6a0ffa61c7b8079144)) by @tuner

## [0.83.0](https://github.com/genome-spy/genome-spy/compare/v0.82.0...v0.83.0) (2026-08-06)

### Bug Fixes

* **core:** align implicit size params with plot viewport ([10fa47f](https://github.com/genome-spy/genome-spy/commit/10fa47fc423768717d9083d7e0b220990b44c8f2)) by @tuner
* **core:** harden FASTA parsing ([995c3c7](https://github.com/genome-spy/genome-spy/commit/995c3c75102e54d07a294831100ea86adae51af7)) by @tuner
* **core:** propagate scale-derived parameters synchronously ([4636247](https://github.com/genome-spy/genome-spy/commit/463624733a0f670d852db4d36bd32daa0303db83)) by @tuner
* **core:** wait for complete initial scale domain ([5694b2c](https://github.com/genome-spy/genome-spy/commit/5694b2c53777159920506cc9b695a7b88fc34f92)) by @tuner

### Features

* **core:** add eager WIG data support ([607761b](https://github.com/genome-spy/genome-spy/commit/607761bc7869ed51f904e706a84ac1f344d0f6b1)) by @tuner
* **core:** add one-dimensional displacement transform ([#454](https://github.com/genome-spy/genome-spy/issues/454)) ([afb3132](https://github.com/genome-spy/genome-spy/commit/afb3132faecd9148245ca5288f21939609dacbb3)) by @tuner
* **core:** add positional offset channels ([#451](https://github.com/genome-spy/genome-spy/issues/451)) ([63c7e57](https://github.com/genome-spy/genome-spy/commit/63c7e57c3ed489373beb424242c3f9b6bf8b3cf7)) by @tuner
* **core:** add stroke-only x and plus point shapes ([1d4a1f8](https://github.com/genome-spy/genome-spy/commit/1d4a1f8d713e0246d9f503f5c6948c29f1cf47a6)) by @tuner
* **core:** add supplementary axis tick values ([5f731b9](https://github.com/genome-spy/genome-spy/commit/5f731b9c5f46b582cf36d49ba7bcb1f842293e70)) by @tuner
* **core:** load binary named datasets without rebuilding views ([#456](https://github.com/genome-spy/genome-spy/issues/456)) ([5f2f8a0](https://github.com/genome-spy/genome-spy/commit/5f2f8a0a04ab4d4b1f53d99552d23df7b670cb10)) by @tuner
* **core:** support scale helpers in expression parameters ([2fe0e8b](https://github.com/genome-spy/genome-spy/commit/2fe0e8ba6dc678fc6e7343971aa240ea5d7b76ee)) by @tuner
* **docs:** show selected solution in ASCAT example ([ea3f0f8](https://github.com/genome-spy/genome-spy/commit/ea3f0f86eea3525ceb100e083c7043aaffbfdd51)) by @tuner

## [0.82.0](https://github.com/genome-spy/genome-spy/compare/v0.81.0...v0.82.0) (2026-08-03)

### Bug Fixes

* **app:** show root parameters in view settings ([f1aedf9](https://github.com/genome-spy/genome-spy/commit/f1aedf9849a2fd7d141bd91db97008bc19b6044e)) by @tuner
* **core:** accept reactive and disabled encodings ([541ac80](https://github.com/genome-spy/genome-spy/commit/541ac809d7340537073e0d419735853c23258ee1)) by @tuner
* **core:** retain all merged data branches ([822a87d](https://github.com/genome-spy/genome-spy/commit/822a87df362be6146379a63fcc85806a2623f2d2)) by @tuner
* **docs:** resolve gallery thumbnail URLs ([4c37a37](https://github.com/genome-spy/genome-spy/commit/4c37a372b71f520a5807d199f8edcdb43deddb89)) by @tuner

### Features

* **core:** add Arrow IPC data loading ([b39a905](https://github.com/genome-spy/genome-spy/commit/b39a90547bb39479f4617b175af340ce6ed93fdf)), closes [#445](https://github.com/genome-spy/genome-spy/issues/445) by @tuner
* **core:** add cross transform ([#443](https://github.com/genome-spy/genome-spy/issues/443)) ([968b8e6](https://github.com/genome-spy/genome-spy/commit/968b8e62dad73fb93ce9148672dad869f79f2bd5)) by @tuner
* **core:** add setIntersection transform and UpSet example ([#449](https://github.com/genome-spy/genome-spy/issues/449)) ([e9708eb](https://github.com/genome-spy/genome-spy/commit/e9708eba19d5e039b5f4fb9f2f0aa3effeab8241)) by @tuner
* **core:** add view-level overhang reservation ([#450](https://github.com/genome-spy/genome-spy/issues/450)) ([f761eff](https://github.com/genome-spy/genome-spy/commit/f761eff02cd9bdefe6ce498800b31c1ca1ec6e2b)) by @tuner
* **docs:** add interactive ASCAT fitting example ([#444](https://github.com/genome-spy/genome-spy/issues/444)) ([9eaba00](https://github.com/genome-spy/genome-spy/commit/9eaba00bbe0dd9173aac65018fc53cb3c4262369)) by @tuner

## [0.81.0](https://github.com/genome-spy/genome-spy/compare/v0.80.0...v0.81.0) (2026-07-27)

### Bug Fixes

* **app:** remove rendered metadata group titles ([bb6ed9c](https://github.com/genome-spy/genome-spy/commit/bb6ed9c8b9901642f34668d7d8f448ccacda46d1)) by @tuner
* **core:** defer lazy source listeners until load ([4afaca8](https://github.com/genome-spy/genome-spy/commit/4afaca8f4a12eaa13a480f6918c3128359a07fe1)) by @tuner
* **core:** inherit encodings in legends ([4f14d4f](https://github.com/genome-spy/genome-spy/commit/4f14d4fa796be5c72ff7f0e11307ff44a168ab47)) by @tuner
* **core:** make legend gradients smoother ([dab7a13](https://github.com/genome-spy/genome-spy/commit/dab7a1383fa29c2b7173cc7c0820d48be5f19f4e)) by @tuner
* **core:** make ruler overlays tooltip inert ([f219839](https://github.com/genome-spy/genome-spy/commit/f2198393fbbeade86d12561f1ba866005af795b7)) by @tuner
* **core:** refresh guides after property mapping ([cd99459](https://github.com/genome-spy/genome-spy/commit/cd9945926667694b6d89bfe495c076512c107bd0)) by @tuner
* **core:** reload unavailable lazy data ([a3b6815](https://github.com/genome-spy/genome-spy/commit/a3b68150207422c2a4660be69bcba8c0a8fca627)) by @tuner
* **core:** show equal genomic endpoints as coordinate ([b1bc8fa](https://github.com/genome-spy/genome-spy/commit/b1bc8faba35be184deb5d8085645e7a4d06cfdb5)) by @tuner
* **core:** suppress initial shared-domain transitions ([889c651](https://github.com/genome-spy/genome-spy/commit/889c6519fb7d5727e4e5a6c9ac015aa7505b3f00)) by @tuner
* **core:** update step-sized views on lazy domain changes ([21d37c5](https://github.com/genome-spy/genome-spy/commit/21d37c5ce15159624a5b3e25d9628af79f74bc12)) by @tuner
* **core:** validate ranged endpoint coordinate spaces ([7ba892f](https://github.com/genome-spy/genome-spy/commit/7ba892fe07ca405592775b57ef52348d3dafde6a)) by @tuner

### Features

* add multiple sequence alignment example ([ead8b70](https://github.com/genome-spy/genome-spy/commit/ead8b708b87bc0e7536e2af6000d8841fa0e11ce)) by @tuner
* **core:** add arrow mark ([#432](https://github.com/genome-spy/genome-spy/issues/432)) ([63b127b](https://github.com/genome-spy/genome-spy/commit/63b127bc259e7ab0947806fdf2a793bd53e2dede)) by @tuner
* **core:** add BAM alignment transforms ([#433](https://github.com/genome-spy/genome-spy/issues/433)) ([cd68477](https://github.com/genome-spy/genome-spy/commit/cd6847759c521d818210459508257a69f0bc26f8)) by @tuner
* **core:** add coordinate lookup transform ([#440](https://github.com/genome-spy/genome-spy/issues/440)) ([feee95b](https://github.com/genome-spy/genome-spy/commit/feee95bb05966e067a367d14dac987a40cb8d43b)) by @tuner
* **core:** add eager VCF support ([fe5919f](https://github.com/genome-spy/genome-spy/commit/fe5919f1f385fe3f948fba3c8a5ba32f7a67c984)) by @tuner
* **core:** add hierarchical resolution ownership ([ef9f534](https://github.com/genome-spy/genome-spy/commit/ef9f534d1fb446330f0beec9a043c823f3e173fd)) by @tuner
* **core:** add lexically scoped named datasets ([#442](https://github.com/genome-spy/genome-spy/issues/442)) ([b0b1c51](https://github.com/genome-spy/genome-spy/commit/b0b1c516d72f0d6bbd48137020d43d55f6103e15)) by @tuner
* **core:** add lookup transform ([#437](https://github.com/genome-spy/genome-spy/issues/437)) ([47cf63f](https://github.com/genome-spy/genome-spy/commit/47cf63f6c5b15b9f733c04fa901e039afd439637)) by @tuner
* **core:** add numeric param transitions ([#435](https://github.com/genome-spy/genome-spy/issues/435)) ([6ea4e64](https://github.com/genome-spy/genome-spy/commit/6ea4e64606ac8bc41342593fc45f3a577d6c2dc9)) by @tuner
* **core:** add tooltip encoding channel ([#434](https://github.com/genome-spy/genome-spy/issues/434)) ([8c3dd29](https://github.com/genome-spy/genome-spy/commit/8c3dd2941bf3181101a97f61e37d43bc328f93b7)) by @tuner
* **core:** add transitioned multiscale stages ([#436](https://github.com/genome-spy/genome-spy/issues/436)) ([ad73f17](https://github.com/genome-spy/genome-spy/commit/ad73f1707d69ed824c380df2a6658519935c8e4e)) by @tuner
* **core:** add window transform and FASTA translation example ([#438](https://github.com/genome-spy/genome-spy/issues/438)) ([17d42db](https://github.com/genome-spy/genome-spy/commit/17d42db0adaaabeaa89e884b6effa4165fab16ce)) by @tuner
* **core:** support configurable zoom extents ([037affa](https://github.com/genome-spy/genome-spy/commit/037affa47dfffd17594b3f0037b7012b97a87cff)) by @tuner
* **core:** support ExprRef view sizing ([dd2f3db](https://github.com/genome-spy/genome-spy/commit/dd2f3db2b6b191aeb1904fe06f491f1fe4b21f2d)) by @tuner
* **core:** support lookup from current input ([51a9a40](https://github.com/genome-spy/genome-spy/commit/51a9a40ab9b8825ff5918159646f8346cbc7e12b)) by @tuner
* **docs:** embed App examples in documentation ([#441](https://github.com/genome-spy/genome-spy/issues/441)) ([68e0084](https://github.com/genome-spy/genome-spy/commit/68e008468b79d068becf4f8f8e6ed722b6343f90)) by @tuner

## [0.80.0](https://github.com/genome-spy/genome-spy/compare/v0.79.1...v0.80.0) (2026-07-02)

### Bug Fixes

* **inspector:** use embed debug host ([9c12121](https://github.com/genome-spy/genome-spy/commit/9c12121a6882b7e047e2bc6f9a57a9ceed7223a3)) by @tuner

### Features

* **core:** add ruler parameters ([#427](https://github.com/genome-spy/genome-spy/issues/427)) ([4947753](https://github.com/genome-spy/genome-spy/commit/49477539919d85bbc3ba83b59356f49d63b5c607)) by @tuner
* **core:** support expression axis tick counts ([3fab6c9](https://github.com/genome-spy/genome-spy/commit/3fab6c984a105b58ccb56ab9c6b7e0e63a7a8656)) by @tuner
* **core:** support spanning interval selections ([#429](https://github.com/genome-spy/genome-spy/issues/429)) ([a02b97f](https://github.com/genome-spy/genome-spy/commit/a02b97f327e7db04bcaa97ea635f19f4d8ac4044)) by @tuner

## [0.79.1](https://github.com/genome-spy/genome-spy/compare/v0.79.0...v0.79.1) (2026-06-26)

### Bug Fixes

* **app:** align internal app peer ranges ([26406df](https://github.com/genome-spy/genome-spy/commit/26406df3dc8a4f1268df845662946f8151a07743)) by @tuner
* **core:** keep side legends from growing grids ([6cad49e](https://github.com/genome-spy/genome-spy/commit/6cad49edb621e38ab571aa63d06e266473900485)) by @tuner
* **core:** keep themed view defaults out of legends ([5b531bf](https://github.com/genome-spy/genome-spy/commit/5b531bf6680fb15c99c02614d460de1a8fcf91d7)) by @tuner
* **core:** omit unlabeled log legend ticks ([a55d560](https://github.com/genome-spy/genome-spy/commit/a55d5608e88299550782422be6bceacfc294b67c)) by @tuner
* **core:** size horizontal corner legends ([f3ce2be](https://github.com/genome-spy/genome-spy/commit/f3ce2be8623b2c144dfeeadf4410a1b33c1a7a93)) by @tuner
* **core:** stack legends outside shared axes ([2a652f2](https://github.com/genome-spy/genome-spy/commit/2a652f28ef77f1189695ce3b904f8a21f76784ae)) by @tuner
* **core:** use deterministic fonts in layout snapshots ([212cad8](https://github.com/genome-spy/genome-spy/commit/212cad8e36a60405d5ace9981ca13746075fdc89)) by @tuner

## [0.79.0](https://github.com/genome-spy/genome-spy/compare/v0.78.0...v0.79.0) (2026-06-26)

### Bug Fixes

* **app:** avoid duplicate SampleView grid chrome ([2d4ce75](https://github.com/genome-spy/genome-spy/commit/2d4ce7574122fc98d4dfd3b544f7748db3015077)) by @tuner
* **app:** clarify matched retention wording ([de96d28](https://github.com/genome-spy/genome-spy/commit/de96d28329cecc52a00c821e3fbbf8e04783cf67)) by @tuner
* **app:** clip metadata rows below titles ([be1e271](https://github.com/genome-spy/genome-spy/commit/be1e271280c8f02ac4dc374654abb5d63b07fa07)) by @tuner
* **app:** defer size legend layout data during peek ([cde9e20](https://github.com/genome-spy/genome-spy/commit/cde9e2099446512733175d46691701655e4ac3ff)) by @tuner
* **app:** handle zero-height SampleView rendering ([a644526](https://github.com/genome-spy/genome-spy/commit/a64452662db4150302b29d6bf3d9e39e80c0f605)) by @tuner
* **app:** hide redundant legend in bar plot ([1e35fa4](https://github.com/genome-spy/genome-spy/commit/1e35fa46d60c6687313c6eec371a3244e938f5ae)) by @tuner
* **app:** refine first-sample wording ([f0f5a44](https://github.com/genome-spy/genome-spy/commit/f0f5a4467958b4016b89a336eba0f6b8fad42055)) by @tuner
* **app:** stabilize middle sample axis selection ([b6ba512](https://github.com/genome-spy/genome-spy/commit/b6ba512881f6a617531de02d249cdb55d76a59f4)) by @tuner
* **core:** apply axis title font styling ([039f2e4](https://github.com/genome-spy/genome-spy/commit/039f2e478317f2a7dee390c2de0ecd4cac05e818)) by @tuner
* **core:** avoid early genome access for track legends ([3e6bebf](https://github.com/genome-spy/genome-spy/commit/3e6bebfa41dc75b8ed3c197117a1d6dd4fe220e8)) by @tuner
* **core:** avoid redundant buffered viewport setup ([97d244f](https://github.com/genome-spy/genome-spy/commit/97d244fbf4c741078a07aa4d92b23c8e09489bf9)) by @tuner
* **core:** coalesce layout reflows ([d4d8afd](https://github.com/genome-spy/genome-spy/commit/d4d8afd1591c0e54657e13a842268ae0b2411ffb)) by @tuner
* **core:** collapse inactive stacked legends ([cc6f58e](https://github.com/genome-spy/genome-spy/commit/cc6f58e4f69a18dd2335ffcf344fadfe83971fd9)) by @tuner
* **core:** correct descending collector sort ([fd8b1a3](https://github.com/genome-spy/genome-spy/commit/fd8b1a3abb5f7a2be5b671913c06ef4cde0923cd)) by @tuner
* **core:** honor title orient none from styles ([847449b](https://github.com/genome-spy/genome-spy/commit/847449b53c285cd2d85a31d976ae2ccd797b7580)) by @tuner
* **core:** ignore chrome in view-level scale mapping ([ccdf747](https://github.com/genome-spy/genome-spy/commit/ccdf747c4be121267d1152174445435faea4e2c1)) by @tuner
* **core:** index point vertices at bin boundaries ([8cad38e](https://github.com/genome-spy/genome-spy/commit/8cad38e0203d8d959fa299638c3d53c5e2eb6c05)) by @tuner
* **core:** inherit default conditional legend styles ([051c37d](https://github.com/genome-spy/genome-spy/commit/051c37dc72f76f8fe708223a2680ed6842d02741)) by @tuner
* **core:** measure vertical locus axis labels correctly ([cebf342](https://github.com/genome-spy/genome-spy/commit/cebf3429341e6d028a60951ee7a35c4148756146)) by @tuner
* **core:** preserve explicit scrollable viewport extents ([0d5a92d](https://github.com/genome-spy/genome-spy/commit/0d5a92d532cf031fa8d313319a111c90e11ada93)) by @tuner
* **core:** propagate legend size constraints ([e9068fd](https://github.com/genome-spy/genome-spy/commit/e9068fd5aae5be1bd8326b7a0b3c13947c30e1d3)) by @tuner
* **core:** propagate nested flex size constraints ([c3b900c](https://github.com/genome-spy/genome-spy/commit/c3b900c11c89e5a59f422c337fac8887709fe176)) by @tuner
* **core:** render bold default font text ([e5a1fec](https://github.com/genome-spy/genome-spy/commit/e5a1feccb6df0f7053bd18018524c5dfa571492e)) by @tuner
* **core:** resolve inherited config bucket styles ([29bbcf2](https://github.com/genome-spy/genome-spy/commit/29bbcf2e0729d3f9797cc3e5a0a1345697040a99)), closes [#414](https://github.com/genome-spy/genome-spy/issues/414) by @tuner
* **core:** skip axis resolution for positional values ([44dec2f](https://github.com/genome-spy/genome-spy/commit/44dec2ff403cdb376283f1eabe2f1261de4900b6)), closes [#412](https://github.com/genome-spy/genome-spy/issues/412) by @tuner
* **core:** skip excluded subtrees for view scales ([efe1ea7](https://github.com/genome-spy/genome-spy/commit/efe1ea7851dd90300c5360c7f7aef72c483a859f)) by @tuner
* **core:** stop chrome titles inheriting sample facets ([d24a52b](https://github.com/genome-spy/genome-spy/commit/d24a52bf00bebae96149a9eeb5c7788fd466a1ba)) by @tuner
* **core:** support quantize scales in GPU rendering ([5ac1c17](https://github.com/genome-spy/genome-spy/commit/5ac1c1712e63600a6f827013cbc0cb383e7d26cf)), closes [#408](https://github.com/genome-spy/genome-spy/issues/408) by @tuner
* **core:** treat concat sizes as preferred layout sizes ([9567fef](https://github.com/genome-spy/genome-spy/commit/9567fefd99db106fa9d06431e16aa4881faf1036)) by @tuner
* preserve clipped axis chrome ([a9acc6d](https://github.com/genome-spy/genome-spy/commit/a9acc6d7c5304b0ce0b280ce7c26b0c35d1f6c6c)) by @tuner

### Features

* **app-agent:** add updated benchmark suite specs ([dc52b4e](https://github.com/genome-spy/genome-spy/commit/dc52b4e21a9878b69c6f6a18d675c6da73a81fcc)) by @okunator
* **app:** add SampleView y-axis lanes ([#404](https://github.com/genome-spy/genome-spy/issues/404)) ([7430c76](https://github.com/genome-spy/genome-spy/commit/7430c76f1fef551462d2743662fbd52128e4b151)) by @tuner
* **app:** group attribute grouping actions ([5c97a06](https://github.com/genome-spy/genome-spy/commit/5c97a0687b3d165bb61dece20011167392a9e6a1)) by @tuner
* **app:** group retain-by-order actions ([0068be7](https://github.com/genome-spy/genome-spy/commit/0068be794a69b49f42aa4967730d70443fc6e5f0)) by @tuner
* **app:** organize attribute filter menu ([77f2f24](https://github.com/genome-spy/genome-spy/commit/77f2f24754e05833a747fb495eb97b1f6313faf9)) by @tuner
* **app:** refine attribute action menus ([4891158](https://github.com/genome-spy/genome-spy/commit/48911588cac2f144d7acc301a5dfdd3533e2aa97)) by @tuner
* **app:** support ascending sample sorting ([7174cf3](https://github.com/genome-spy/genome-spy/commit/7174cf397888d9dd141c77989257c5b4e5c73963)) by @tuner
* **core:** add directional viewport clipping ([#406](https://github.com/genome-spy/genome-spy/issues/406)) ([255cf26](https://github.com/genome-spy/genome-spy/commit/255cf2672a3006ed0ab9fc7a0dcdb165464b1942)) by @tuner
* **core:** add pixel constraints to flex sizes ([71fc032](https://github.com/genome-spy/genome-spy/commit/71fc0328ad44d66d63cb1920fa02ca01ed6b164a)) by @tuner
* **core:** add public view mutation API ([#422](https://github.com/genome-spy/genome-spy/issues/422)) ([4e60399](https://github.com/genome-spy/genome-spy/commit/4e60399c319a0e12bce861ad01cca426bd3e44af)) by @tuner
* **core:** add ranged axis title fitting ([bafa3f7](https://github.com/genome-spy/genome-spy/commit/bafa3f7b8033f0715f316564e87dc30b04f3f9cb)) by @tuner
* **core:** add track legend defaults ([649dccb](https://github.com/genome-spy/genome-spy/commit/649dccbfd76b598b4a6c4f396d0f54634bcd5d68)) by @tuner
* **core:** add view-level axis and legend config ([52ce5f6](https://github.com/genome-spy/genome-spy/commit/52ce5f62ee5d26489fd2ee01d39a7d05da9ce5f6)) by @tuner
* **core:** cull axis labels by visible range ([#407](https://github.com/genome-spy/genome-spy/issues/407)) ([f822509](https://github.com/genome-spy/genome-spy/commit/f822509728dd1637721fb6e1f230c9eb6509bc32)) by @tuner
* **core:** legends ([#409](https://github.com/genome-spy/genome-spy/issues/409)) ([e4ba9fa](https://github.com/genome-spy/genome-spy/commit/e4ba9faaab2084a228685c2044e0151871c82a46)) by @tuner
* **core:** reactive multi-url data sources ([#403](https://github.com/genome-spy/genome-spy/issues/403)) ([b9bdeb2](https://github.com/genome-spy/genome-spy/commit/b9bdeb2f96e5e8afe5e84374a096cf7be4cdcd07)) by @tuner
* **core:** reserve layout space for view titles ([#418](https://github.com/genome-spy/genome-spy/issues/418)) ([742729a](https://github.com/genome-spy/genome-spy/commit/742729ae1728757385106b12154dc587bab0ecd8)) by @tuner
* **core:** support inside axes ([#405](https://github.com/genome-spy/genome-spy/issues/405)) ([ebccf77](https://github.com/genome-spy/genome-spy/commit/ebccf77294463b890f05ed25b6fc2b9ed984ebde)) by @tuner
* **core:** support Vega-Lite-style view size defaults ([#421](https://github.com/genome-spy/genome-spy/issues/421)) ([657892c](https://github.com/genome-spy/genome-spy/commit/657892cb725282c516edfeab2e7776488a43ec56)) by @tuner
* **inspector:** add GenomeSpy runtime inspector ([#425](https://github.com/genome-spy/genome-spy/issues/425)) ([0151c5d](https://github.com/genome-spy/genome-spy/commit/0151c5db16b825af760a9fbedb3a4f4df838c7a1)) by @tuner

## [0.78.0](https://github.com/genome-spy/genome-spy/compare/v0.77.0...v0.78.0) (2026-06-11)

### Bug Fixes

* **app:** handle initially hidden sample labels ([f6b29d3](https://github.com/genome-spy/genome-spy/commit/f6b29d3c2ed3dbd8014b05ff1e1c11922d037297)) by @tuner
* **app:** remove bookmark timestamps ([6b13e3b](https://github.com/genome-spy/genome-spy/commit/6b13e3bd02e6302a864b98cb67fc8aae250e41d1)) by @tuner
* **app:** resolve bookmark note assets from remote source ([9e8a89f](https://github.com/genome-spy/genome-spy/commit/9e8a89f419953b708c87fafede57881d7fdddc33)) by @tuner
* **app:** wait for metadata before bookmark replay ([b3a6edb](https://github.com/genome-spy/genome-spy/commit/b3a6edbf65e0c5c20033cd2090437ad02d36c2ac)) by @tuner
* **core:** allow index scales for ordinal lanes ([0a0ee3c](https://github.com/genome-spy/genome-spy/commit/0a0ee3ce5432b8c37892468189ac85f9a6b8869d)) by @tuner
* **core:** show tooltips as manual popovers ([8c76a31](https://github.com/genome-spy/genome-spy/commit/8c76a314289cad97573f8062270868d8c9c0c53c)) by @tuner

### Features

* **app:** bookmarkable plots ([#402](https://github.com/genome-spy/genome-spy/issues/402)) ([9072c04](https://github.com/genome-spy/genome-spy/commit/9072c0499c75cfdc42c6f2f2d7c734398a08d684)) by @tuner
* **core:** align scale domain expressions ([70c6bef](https://github.com/genome-spy/genome-spy/commit/70c6befd12384b0b64d01080b2649956a53d53ef)) by @tuner
* **core:** view level scale config ([#401](https://github.com/genome-spy/genome-spy/issues/401)) ([428372a](https://github.com/genome-spy/genome-spy/commit/428372acd322c1eb1063f780bcb6335e73009aed)) by @tuner

## [0.77.0](https://github.com/genome-spy/genome-spy/compare/v0.76.0...v0.77.0) (2026-06-04)

### Bug Fixes

* **app-agent:** clarify pooled selection feature summaries ([9707463](https://github.com/genome-spy/genome-spy/commit/970746350eeb1cda69f8af1fc909e064f2ff5f4b)) by @tuner
* **app-agent:** forward agent turn abort signal ([d4e96c2](https://github.com/genome-spy/genome-spy/commit/d4e96c226efc6ec415c2f58b5cb3c04a580c69ea)) by @tuner
* **app-agent:** guide recovery from missing attributes ([0832af2](https://github.com/genome-spy/genome-spy/commit/0832af22d1673b4045ec226ca1c50d1bd8db5f4d)) by @tuner
* **app-agent:** log agent loop failures ([76e011b](https://github.com/genome-spy/genome-spy/commit/76e011b95a3adc0d0d55617fb675e35364ac6556)) by @tuner
* **app-agent:** reject invalid parameter value types ([826dbc4](https://github.com/genome-spy/genome-spy/commit/826dbc4ee30e7ea43d60dbd7fed6cd442b438df9)) by @tuner
* **app-agent:** restore canvas focus when closing chat ([8f93e9b](https://github.com/genome-spy/genome-spy/commit/8f93e9bbb2ff0e5a97e6851e8dc2e08cdb25090e)) by @tuner
* **app-agent:** use wildcard for datum field search ([1e5940c](https://github.com/genome-spy/genome-spy/commit/1e5940cce54735b9e7369aded92a8a4e84c3c780)) by @tuner
* **app:** avoid double-counting sample sidebar width ([44b6ff7](https://github.com/genome-spy/genome-spy/commit/44b6ff719a47f4fb192df8ada13bd2a1e8807f91)) by @tuner
* **app:** blur focus when hiding side panels ([83aa0bb](https://github.com/genome-spy/genome-spy/commit/83aa0bb793772b3eca2d6d8cabe30e98cdb556c4)) by @tuner
* **app:** shorten metadata attribute menu labels ([f8e0fad](https://github.com/genome-spy/genome-spy/commit/f8e0fad6ea6b1ca65a1cae0a2c7a35c3b367bb4a)) by @tuner
* **core:** avoid disabling vertex attributes on mark disposal ([4b4b518](https://github.com/genome-spy/genome-spy/commit/4b4b5189465f7363999feea5f021cf1ad3f06a90)) by @tuner
* **core:** stabilize tiny rects ([ad8f08c](https://github.com/genome-spy/genome-spy/commit/ad8f08c4935126ffc5df0946d2fd40bcfc580fd0)) by @tuner
* **core:** update scored labels on domain changes ([e42c101](https://github.com/genome-spy/genome-spy/commit/e42c10144875968352e9a22992575d02e02dbda7)) by @tuner

### Features

* **app-agent:** agent benchmark workflows ([#381](https://github.com/genome-spy/genome-spy/issues/381)) ([26f1f0f](https://github.com/genome-spy/genome-spy/commit/26f1f0fb1399a145e3f5ab1e81b490d2d2bfef6b)) by @okunator
* **app-agent:** compact sample attributes in agent context ([cbf2dbb](https://github.com/genome-spy/genome-spy/commit/cbf2dbbc6421072589b0c9d4a5afc209b565558d)) by @tuner
* **app-agent:** expose metadata sources to agent ([433bdf9](https://github.com/genome-spy/genome-spy/commit/433bdf9068afc36ce8c7e338a5452ad8a0864477)) by @tuner
* **app-agent:** recover from stuck agent loops ([c2c8219](https://github.com/genome-spy/genome-spy/commit/c2c821989ba7776c67b647d6213241d052e283d3)) by @tuner
* **app:** add sample group-level actions ([#380](https://github.com/genome-spy/genome-spy/issues/380)) ([623d23b](https://github.com/genome-spy/genome-spy/commit/623d23bf071e56b4726fb39de2f4a75c7c27d353)) by @tuner
* **app:** configure sample layout ([2e94a77](https://github.com/genome-spy/genome-spy/commit/2e94a7759b853e2129676b71b2606514dac1108c)) by @tuner
* **app:** show missing metadata cells ([4f14867](https://github.com/genome-spy/genome-spy/commit/4f14867197841727a912c6bbf354798bb053378c)) by @tuner
* **core:** autoscroll tooltip containers ([08c1f19](https://github.com/genome-spy/genome-spy/commit/08c1f1970cd5aa4336b8fcc0ea91e1ac096f40cb)) by @tuner
* **core:** expose params in embed api ([0b45810](https://github.com/genome-spy/genome-spy/commit/0b45810a69a36bb1dc627233c0800442c2dd75c3)) by @tuner
* **core:** support immediate zoom rendering ([542e1ea](https://github.com/genome-spy/genome-spy/commit/542e1eaf91a7592577b81215921c29aa28473421)) by @tuner
* **embed-examples:** add scale linking between embeds ([8963c84](https://github.com/genome-spy/genome-spy/commit/8963c84e591827f506ec29dc8669d03ebbd9cb22)) by @tuner

### Performance Improvements

* **core:** batch BigWig interval requests ([47a1eff](https://github.com/genome-spy/genome-spy/commit/47a1eff57ce327ab7b39e2a87ca967e7fbda1469)), closes [GMOD/bbi-js#84](https://github.com/GMOD/bbi-js/issues/84) by @tuner

## [0.76.0](https://github.com/genome-spy/genome-spy/compare/v0.75.0...v0.76.0) (2026-05-25)

### Bug Fixes

* **app-agent:** explain missing selection aggregation op ([a7043df](https://github.com/genome-spy/genome-spy/commit/a7043df806ccbd81366418e59ac60a7b5bcb0fb5)) by @tuner
* **app-agent:** include metadata colors in attribute summaries ([ee71984](https://github.com/genome-spy/genome-spy/commit/ee719846c0d44c6eb09ebacc40486e76f2c3d1c1)) by @tuner
* **app-agent:** keep rejected tool output after volatile context ([91597a9](https://github.com/genome-spy/genome-spy/commit/91597a97569da855acf0a662183e7df98a7fa089)) by @tuner
* **app-agent:** keep volatile context after history ([b3034c4](https://github.com/genome-spy/genome-spy/commit/b3034c48e10f61b5acb3f815eec005de3d39e06c)) by @tuner
* **app-agent:** materialize chat summary set entries ([af4e28e](https://github.com/genome-spy/genome-spy/commit/af4e28e2d744ca84f3dbd4dac9b1039c6419831e)) by @tuner
* **app-agent:** normalize local provider tool output ([e84bb50](https://github.com/genome-spy/genome-spy/commit/e84bb505b3e9f6e381e996e627386cd04ac47c1e)) by @tuner
* **app-agent:** preserve logical brush attributes ([ca8e19d](https://github.com/genome-spy/genome-spy/commit/ca8e19d087f0c302b2dd35756466a3e1e4f135e4)) by @tuner
* **app-agent:** remove clarification support ([e635540](https://github.com/genome-spy/genome-spy/commit/e635540282086fcfa204172943215f72550c8ee0)) by @tuner
* **app-agent:** scope feature filters to derive metadata ([afa206f](https://github.com/genome-spy/genome-spy/commit/afa206ff5b3b06ec66fc03e1a9682144f0f79e12)) by @tuner
* **app-agent:** split app agent subpath bundles ([ab374c0](https://github.com/genome-spy/genome-spy/commit/ab374c0f936006d646e4de671c7994b9bcf517bc)) by @tuner
* **app-agent:** type narrow selection aggregation notes ([8f8480f](https://github.com/genome-spy/genome-spy/commit/8f8480f6c1cceb2d8f64acc73ba39f0e96434b77)) by @tuner
* **app:** apply derived metadata scale defaults in actions ([ef27a7e](https://github.com/genome-spy/genome-spy/commit/ef27a7eb0da95ec2afa9335d7a6c647e403f58b3)) by @tuner
* **app:** avoid materializing inferred metadata scales ([db6ae89](https://github.com/genome-spy/genome-spy/commit/db6ae8946389e2e45e5fe862a0724e911b18e6f7)) by @tuner
* **app:** block sidebar zoom and pan interactions ([6b0a2be](https://github.com/genome-spy/genome-spy/commit/6b0a2be9be76438eb3ba3a050ab9c672d3b4b2f8)) by @tuner
* **app:** include sample pane axes in zoom hit testing ([5d603c0](https://github.com/genome-spy/genome-spy/commit/5d603c0c20c1db080c65b34144fa9ea44d63f3fe)) by @tuner
* **app:** keep threshold group titles aligned ([3648568](https://github.com/genome-spy/genome-spy/commit/3648568c9c11bfcaf002aa9b91309449623a6fb2)) by @tuner
* **app:** tidy sample sidebar spacing ([9a3a568](https://github.com/genome-spy/genome-spy/commit/9a3a5683fce05db1b174e776de84e40da988d217)) by @tuner
* **core:** adjust vertex placement in `link` mark for smoother curves ([2945b13](https://github.com/genome-spy/genome-spy/commit/2945b13f0d2ba7ba31804a5e64a1beb256eac978)) by @tuner
* **core:** include semanticScore in encoded fields ([94cc799](https://github.com/genome-spy/genome-spy/commit/94cc799fcc95313f7b7924036d9358fe13127e0a)) by @tuner
* **core:** keep axis lazy sources in minimal entrypoint ([03a91e5](https://github.com/genome-spy/genome-spy/commit/03a91e590de287550d4f77e399ce962dea920882)) by @tuner
* **core:** make shared mark defaults fallback-only ([4a5a76a](https://github.com/genome-spy/genome-spy/commit/4a5a76a340df24be5605a1db8903186d16a0058a)) by @tuner
* **core:** match Vega heatmap color scheme ([c6aad4e](https://github.com/genome-spy/genome-spy/commit/c6aad4e555a6d9e9abcfe0ffc7c72d5525b40cae)) by @tuner
* **core:** repaint after physical canvas resize ([98ff4e5](https://github.com/genome-spy/genome-spy/commit/98ff4e54f8503f46cff48f79d925c7faa07822fa)) by @tuner
* **core:** support scheme parameter objects ([a4fa58e](https://github.com/genome-spy/genome-spy/commit/a4fa58e44ed9e089a4cae0cd5556e290eba79155)) by @tuner
* **core:** tolerate temporarily empty linked selections ([4e2e028](https://github.com/genome-spy/genome-spy/commit/4e2e028b55b2f308cdf5c70602cee9e10670da32)) by @tuner

### Features

* **app-agent:** add intent action type docs tool ([#376](https://github.com/genome-spy/genome-spy/issues/376)) ([10943f8](https://github.com/genome-spy/genome-spy/commit/10943f8afbde25935fdf2c703624154dbb14c91c)) by @tuner
* **app-agent:** characterize sample attribute plots ([#371](https://github.com/genome-spy/genome-spy/issues/371)) ([ba35669](https://github.com/genome-spy/genome-spy/commit/ba3566955641ccceeb028423107741e3c91b2002)) by @tuner
* **app-agent:** clarify selection aggregation summaries ([#373](https://github.com/genome-spy/genome-spy/issues/373)) ([f2c4d2c](https://github.com/genome-spy/genome-spy/commit/f2c4d2c980f5dc74bf04751cf452950b192dc506)) by @tuner
* **app-agent:** dock agent chat panel ([#379](https://github.com/genome-spy/genome-spy/issues/379)) ([479b120](https://github.com/genome-spy/genome-spy/commit/479b120f74c66f4558f8ad679c7a32422e7abc33)) by @tuner
* **app:** add histogram threshold comparison input ([703d69c](https://github.com/genome-spy/genome-spy/commit/703d69c2825b0f8aecbc8496421f616d5b5ecccf)) by @tuner
* **app:** add metadata semantic types ([a05dee1](https://github.com/genome-spy/genome-spy/commit/a05dee16a010f8865f4351cb0905ca289dd5d34d)) by @tuner
* **app:** derive metadata from feature-filtered interval aggregation ([#375](https://github.com/genome-spy/genome-spy/issues/375)) ([e778f4c](https://github.com/genome-spy/genome-spy/commit/e778f4cba92b68e9920a9f55519db78eced58e1d)) by @tuner
* **app:** introduce experimental app-agent ([#368](https://github.com/genome-spy/genome-spy/issues/368)) ([429acd7](https://github.com/genome-spy/genome-spy/commit/429acd717ab35881231f9bd3d034bccbba4c9eaa)) by @tuner
* **app:** retain categories by attribute condition ([#374](https://github.com/genome-spy/genome-spy/issues/374)) ([8446168](https://github.com/genome-spy/genome-spy/commit/844616822fb05f56d10f374a160365fabbf43f3a)) by @tuner
* **app:** support custom threshold group titles ([93884c8](https://github.com/genome-spy/genome-spy/commit/93884c8dbc1e7d269551f7659805844406702c37)) by @tuner
* **core:** add semantic descriptions to core specs ([df53c51](https://github.com/genome-spy/genome-spy/commit/df53c517b5f0c66dc74ae45405646eb5596b34d0)) by @tuner
* **core:** add tabix TSV source ([6663f15](https://github.com/genome-spy/genome-spy/commit/6663f1510b0a28f7593485e69722162cf7347d28)) by @tuner
* **core:** describe transform steps ([bdf601f](https://github.com/genome-spy/genome-spy/commit/bdf601ff6edab69774912beeb6453ad3f0089e8e)) by @tuner
* **core:** handle concat gaps during zoom and pan ([b9c587b](https://github.com/genome-spy/genome-spy/commit/b9c587bf8f6af3b8b4c2077ad93dca79bdfc7177)) by @tuner
* surface metadata descriptions ([82ed12f](https://github.com/genome-spy/genome-spy/commit/82ed12f52410de42b26b01124a810c37ef900955)) by @tuner

## [0.75.0](https://github.com/genome-spy/genome-spy/compare/v0.74.0...v0.75.0) (2026-03-27)

### Bug Fixes

* **app:** enable sample actions for data with categorical `x` scale ([#366](https://github.com/genome-spy/genome-spy/issues/366)) ([cef7054](https://github.com/genome-spy/genome-spy/commit/cef70542f510adb7844c96ecdf54127f8dfecf2e)) by @tuner
* **app:** suppress metadata tooltip during drag ([12f21a5](https://github.com/genome-spy/genome-spy/commit/12f21a5390475be04d10c05f18c5bd1430bb95ab)) by @tuner
* **core:** cache scale resolution ordering ([7282900](https://github.com/genome-spy/genome-spy/commit/72829006696aa3e7c9078fca2ce248aae10749ed)) by @tuner
* **core:** keep tooltip stable through click press ([371e6e6](https://github.com/genome-spy/genome-spy/commit/371e6e604d0191f05710fd79fe0978b909994f5b)) by @tuner
* **core:** reduce flowBuilder type complexity ([a7b99a5](https://github.com/genome-spy/genome-spy/commit/a7b99a59d1db1f6c7fd7b5d2ddde2edd43f0b009)) by @tuner
* **core:** stabilize locus axis ticks ([06ab267](https://github.com/genome-spy/genome-spy/commit/06ab26748b69d760f2636e1159ebf380531cf4a0)) by @tuner
* **core:** widen spec typings for shared examples ([b6a9f3f](https://github.com/genome-spy/genome-spy/commit/b6a9f3f3150ef8abedeed927c10e1f75bf1a5fa4)) by @tuner

### Features

* **core:** add channel-scoped scale expression helpers ([#367](https://github.com/genome-spy/genome-spy/issues/367)) ([c2d4a5d](https://github.com/genome-spy/genome-spy/commit/c2d4a5d2c42c4ba9a076c1ea9ccbd4c44220a283)) by @tuner
* **core:** support explicit columns for headerless dsv ([503c68a](https://github.com/genome-spy/genome-spy/commit/503c68a2dcb4b1ffe86fdce7d16e1e23409370dd)) by @tuner

### Performance Improvements

* **core:** extract x-index post-pass ([b92a042](https://github.com/genome-spy/genome-spy/commit/b92a04232d286c6febcfc0bd6577cba563be3002)) by @tuner
* **core:** skip locus data-domain extraction ([aa3d3f0](https://github.com/genome-spy/genome-spy/commit/aa3d3f00734fb933e9d3b393456a40266d1fd63a)) by @tuner

## [0.74.0](https://github.com/genome-spy/genome-spy/compare/v0.73.0...v0.74.0) (2026-03-24)

### Bug Fixes

* add react component regression coverage ([44c6602](https://github.com/genome-spy/genome-spy/commit/44c6602aed8b78c558803e2a51b1b65d8753abc2)) by @tuner
* **app:** baseline extracted samples in provenance ([c06bdc5](https://github.com/genome-spy/genome-spy/commit/c06bdc53723ab7432d32b0ef1d22126c66579eef)) by @tuner
* **app:** hide sample label tooltip fields ([85f1c15](https://github.com/genome-spy/genome-spy/commit/85f1c15b58a2c701bad771fa702d8aa16ad94af7)) by @tuner
* **core:** align conditional color schema with runtime ([53934f4](https://github.com/genome-spy/genome-spy/commit/53934f47d420104b891791eef59d19f53c42227c)) by @tuner
* **core:** align half-open ranged text ([866461a](https://github.com/genome-spy/genome-spy/commit/866461a3e824273cd618352bbf543bc25f9cc5a2)) by @tuner
* **core:** avoid eager locus scale init in zoomability checks ([e36e4b7](https://github.com/genome-spy/genome-spy/commit/e36e4b7ac365bef1774f77f22599a77b41baa285)) by @tuner
* **core:** cache zoomability checks ([fecd0d1](https://github.com/genome-spy/genome-spy/commit/fecd0d162a313ed330478e05f8d64b79ee1e99a4)) by @tuner
* **core:** choose interpolating family for continuous color scales ([6d343e5](https://github.com/genome-spy/genome-spy/commit/6d343e5f7899b5b6cd5f229b4b860cc91692f4ca)), closes [#69](https://github.com/genome-spy/genome-spy/issues/69) by @tuner
* **core:** flush aggregate batches per facet ([e358757](https://github.com/genome-spy/genome-spy/commit/e358757aa41257d9777cbc8552c66bf9af8911bb)) by @tuner
* **core:** include conditional fields in encoded field discovery ([dd5e0fa](https://github.com/genome-spy/genome-spy/commit/dd5e0fa4229a4c9b3b3cb10d978c68ebf10c36cd)) by @tuner
* **core:** make axis tick spacing constant for locus scale ([28cab95](https://github.com/genome-spy/genome-spy/commit/28cab95068b8ed022335fde16786a0fc99a8ee51)) by @tuner
* **core:** match Vega expression sequence helpers ([376f601](https://github.com/genome-spy/genome-spy/commit/376f6011f46c07a8155cf9980db761852a2ecc0f)) by @tuner
* **core:** measure axis label extents dynamically ([#360](https://github.com/genome-spy/genome-spy/issues/360)) ([d7df219](https://github.com/genome-spy/genome-spy/commit/d7df2191b415fc188eb6b7911cf74d7dc5d09594)) by @tuner
* **core:** normalize inclusive index and locus domains ([a01251d](https://github.com/genome-spy/genome-spy/commit/a01251d3f1c2ac95d3f9b67d13c3352d86246548)), closes [#148](https://github.com/genome-spy/genome-spy/issues/148) by @tuner
* **core:** normalize legacy built-in genomes correctly ([e189d5d](https://github.com/genome-spy/genome-spy/commit/e189d5d8b44af9fafbeb52522b97c2af55b42a27)) by @tuner
* **core:** preserve explicit size params in descendants ([7a01cf6](https://github.com/genome-spy/genome-spy/commit/7a01cf65f2f0743b877b6cc45f24ce6e54635f2d)) by @tuner
* **core:** preserve explicit zoom subscriptions ([ac80117](https://github.com/genome-spy/genome-spy/commit/ac80117b6a99e290fcf06ddd964623cd0cc4362f)) by @tuner
* **core:** resolve axis titles for conditional fields ([8d6e732](https://github.com/genome-spy/genome-spy/commit/8d6e7322cc7ea0e3a554b8b3aa5b381162f66494)) by @tuner
* **core:** restore tooltip after context menu selection ([fcaa168](https://github.com/genome-spy/genome-spy/commit/fcaa1686ae825ced806434748ba7ea3e00cadc0c)) by @tuner
* **core:** scope injected container styles ([7050a8f](https://github.com/genome-spy/genome-spy/commit/7050a8f8b4dd1dbdb433cdbb8d561fee47fa2eb8)), closes [#244](https://github.com/genome-spy/genome-spy/issues/244) by @tuner
* **core:** show color hint in tooltip for chrom fields when needed ([58e13f9](https://github.com/genome-spy/genome-spy/commit/58e13f90eae9c066a6f276718adea1f7ec9ba296)) by @tuner
* **core:** thin exact locus ticks when zooming in close enough ([dfcf938](https://github.com/genome-spy/genome-spy/commit/dfcf93866339586a430331a257d58332d36a4d55)) by @tuner
* **core:** validate shared selection-linked scale domains ([1e9ecbd](https://github.com/genome-spy/genome-spy/commit/1e9ecbd77a4a429dd37108d24e8524b84285ae13)) by @tuner
* persist deploy credentials for site push ([3fa749a](https://github.com/genome-spy/genome-spy/commit/3fa749a38dec4f7851d7a4367fbc3e04813901fe)) by @tuner
* **react-component:** update react test setup ([4a8c425](https://github.com/genome-spy/genome-spy/commit/4a8c42589c766501a9203c5428a457b5613a76da)) by @tuner
* **test:** silence expected warning cases ([3760587](https://github.com/genome-spy/genome-spy/commit/3760587e0911cd77b3e8478f5bd4224a1aafc1ee)) by @tuner

### Features

* `config` and themes ([#340](https://github.com/genome-spy/genome-spy/issues/340)) ([70f5abe](https://github.com/genome-spy/genome-spy/commit/70f5abe8a97d2371b66272d06ee6c6c34429e5f7)) by @tuner
* **app:** infer sample label width from measured text ([c2ad4a1](https://github.com/genome-spy/genome-spy/commit/c2ad4a19c1c2a6d875fec4b7894dfc6094690daf)) by @tuner
* **core:** add lean minimal entrypoint and trim optional loaders ([#365](https://github.com/genome-spy/genome-spy/issues/365)) ([90e5ccf](https://github.com/genome-spy/genome-spy/commit/90e5ccffebdded158eb976da25b654151d503d10)) by @tuner
* **core:** add quartile aggregate ops and boxplot example ([83287b8](https://github.com/genome-spy/genome-spy/commit/83287b8edd1e26bbf87d15b48d0a1503f818a611)) by @tuner
* **core:** add zindex support for grid decorations ([c82b7ff](https://github.com/genome-spy/genome-spy/commit/c82b7ffb50a644014ed9883706d66f93d22a9631)), closes [#103](https://github.com/genome-spy/genome-spy/issues/103) by @tuner
* **core:** support custom fonts in measureText ([9e1c9c4](https://github.com/genome-spy/genome-spy/commit/9e1c9c4dc018da71e88dd699ab8b06655412bd28)) by @tuner
* **core:** tick mark ([#356](https://github.com/genome-spy/genome-spy/issues/356)) ([10e1bb1](https://github.com/genome-spy/genome-spy/commit/10e1bb17a52c4644e3173b09a410422305150529)) by @tuner

### Performance Improvements

* **core:** avoid domain feedback loops ([1f3a084](https://github.com/genome-spy/genome-spy/commit/1f3a084b838b51641ef23c3ec2a2442e883c0bab)) by @tuner

## [0.73.0](https://github.com/genome-spy/genome-spy/compare/v0.72.0...v0.73.0) (2026-03-12)

### Bug Fixes

* **app:** refresh hidden summaries on visibility restore ([b0d4490](https://github.com/genome-spy/genome-spy/commit/b0d4490a19f6b2463d6fff2a271a4293f992ad7b)), closes [#342](https://github.com/genome-spy/genome-spy/issues/342) by @tuner
* **core:** allow page wheel scroll on non-zoomable views, capture when zoomable ([99685dc](https://github.com/genome-spy/genome-spy/commit/99685dc4668585d68b8cde987f0419cf02b7e31b)) by @tuner
* **core:** clarify unmapped tooltip color legends ([7138538](https://github.com/genome-spy/genome-spy/commit/7138538fdfc7cca88c6f99d5d01b8ef6d4f62053)) by @tuner
* **core:** handle non-mouse wheel events in interval zoom ([2dbe533](https://github.com/genome-spy/genome-spy/commit/2dbe533880c72ae0655b604aa58788f6401609f4)) by @tuner
* **core:** reduce blur at fractional DPR ([76c1ab3](https://github.com/genome-spy/genome-spy/commit/76c1ab3184a6aab7eb5b476c227b870600dfd5ef)), closes [#234](https://github.com/genome-spy/genome-spy/issues/234) by @tuner
* **core:** skip empty lines in bed and bedpe formats ([a72236c](https://github.com/genome-spy/genome-spy/commit/a72236c86b210a18c4287a1789bdd7281805d190)) by @tuner

### Features

* **core:** add interval brushing-and-linking with selection-driven scale domains ([#343](https://github.com/genome-spy/genome-spy/issues/343)) ([6db392d](https://github.com/genome-spy/genome-spy/commit/6db392d0e3b27287bdeda8be319a78618faaa714)) by @tuner
* **core:** add zoom snapping to link mark endpoints ([72bf275](https://github.com/genome-spy/genome-spy/commit/72bf275c1e61d566eb94cbf375db77c00d45a24c)), closes [#291](https://github.com/genome-spy/genome-spy/issues/291) by @tuner
* **core:** multi-touch gesture zooming and panning ([#336](https://github.com/genome-spy/genome-spy/issues/336)) ([b90880f](https://github.com/genome-spy/genome-spy/commit/b90880f6bfb45568289222f81b5402d6cce6360b)) by @tuner
* **core:** support eager BED and BEDPE in url data ([#349](https://github.com/genome-spy/genome-spy/issues/349)) ([804197e](https://github.com/genome-spy/genome-spy/commit/804197e596eee5253380420dfbb012a805306dee)) by @tuner
* **core:** support gzip-compressed eager URL data ([#353](https://github.com/genome-spy/genome-spy/issues/353)) ([f077aa2](https://github.com/genome-spy/genome-spy/commit/f077aa2456b572e4ecb84322ed3aa04df2323c8d)) by @tuner
* **core:** support multi-assembly locus scales and modernize assembly configuration ([#351](https://github.com/genome-spy/genome-spy/issues/351)) ([ce61278](https://github.com/genome-spy/genome-spy/commit/ce61278ea13160bd982f098aeea096401ee78009)) by @tuner
* reorganize shared examples across docs, playground, and screenshot tooling ([#354](https://github.com/genome-spy/genome-spy/issues/354)) ([0be3e10](https://github.com/genome-spy/genome-spy/commit/0be3e10e4e7bcd3b57dc803e65934d0bcb23008a)) by @tuner

### Performance Improvements

* **core:** disable mipmaps for selection hash textures ([5dc8edc](https://github.com/genome-spy/genome-spy/commit/5dc8edc56b41cf1127cf370a5cb27079b90581b7)) by @tuner

## [0.72.0](https://github.com/genome-spy/genome-spy/compare/v0.71.0...v0.72.0) (2026-02-25)

### Features

* **app:** add provenance-aware related-item point selection expansion ([#335](https://github.com/genome-spy/genome-spy/issues/335)) ([a960c90](https://github.com/genome-spy/genome-spy/commit/a960c9000ab8904f1c47483a9417fd181c009483)) by @tuner
* **core:** add eager parquet format support with optimized object-row reader ([#334](https://github.com/genome-spy/genome-spy/issues/334)) ([c8ebbc8](https://github.com/genome-spy/genome-spy/commit/c8ebbc849b8d5d2ef1afe5e8defb7769797a9e0e)) by @tuner

### Performance Improvements

* **core:** radix sort micro optimization ([d90011f](https://github.com/genome-spy/genome-spy/commit/d90011f6e544fe0bc2f4754d4734d12f19f051a8)) by @
* **core:** switch point-selection lookup to hashed textures ([c770170](https://github.com/genome-spy/genome-spy/commit/c7701702deb2488496f7b83c290dcdc98aac39a7)) by @tuner

## [0.71.0](https://github.com/genome-spy/genome-spy/compare/v0.70.0...v0.71.0) (2026-02-24)

### Bug Fixes

* **app:** align jsconfig with test type-check config ([8281ad3](https://github.com/genome-spy/genome-spy/commit/8281ad318fcd9bad9b1d661fc5e01875dec43208)) by @tuner
* **app:** disambiguate provenance labels by import scope ([7587af0](https://github.com/genome-spy/genome-spy/commit/7587af0dfbf6b2f9df6dc7c9be5e0a1b09b109d0)) by @tuner
* **app:** keep view highlight in sync with visibility toggles ([2045745](https://github.com/genome-spy/genome-spy/commit/204574501e92bd081c50db222d861b494db7cf60)) by @tuner
* **app:** make test:tsc check source and tests ([819e91b](https://github.com/genome-spy/genome-spy/commit/819e91b7dc5013fd919b8f2b5b18e2b240ef4615)) by @tuner
* **app:** parent summary views under summary container ([b6aa355](https://github.com/genome-spy/genome-spy/commit/b6aa355baad55728989792abf2d4ed4178320b6c)) by @tuner
* **app:** require fresh hover for view highlight after toggles ([699046c](https://github.com/genome-spy/genome-spy/commit/699046c5d3397e819fc32fb4b54c2e664c6894ff)) by @tuner
* **app:** saveImageDialog sizing ([116df34](https://github.com/genome-spy/genome-spy/commit/116df34a97eee05b61639c9ad08c8485c5701c73)) by @tuner
* **app:** support delimiter commit in metadata multi-select ([a2724d1](https://github.com/genome-spy/genome-spy/commit/a2724d15dcd314c839b95c46d47a1eae82c28776)) by @tuner
* **app:** type-check app tests without publishing test typings ([3745374](https://github.com/genome-spy/genome-spy/commit/37453749f5142743943ad0a800bcc966845565f9)) by @tuner
* **core:** render loading indicators above canvas by DOM order ([be61f76](https://github.com/genome-spy/genome-spy/commit/be61f76b5c9d13bbffffed673f6ef4940398896b)) by @tuner
* **core:** resolve scoped selectors by data ancestry ([81a9838](https://github.com/genome-spy/genome-spy/commit/81a9838373cd319ac2fcb1dddf86fb8d5c33c7b1)) by @tuner

### Features

* **app:** add radio groups for configurable visibility ([#332](https://github.com/genome-spy/genome-spy/issues/332)) ([99f44e0](https://github.com/genome-spy/genome-spy/commit/99f44e05efc53709ad5e3f0657b374dc1b74b055)) by @tuner
* **app:** show GenomeSpy version in the toolbar ([123a252](https://github.com/genome-spy/genome-spy/commit/123a25205445534db9af79e7e87883b278de5552)) by @tuner
* **core:** add smooth WASD keyboard pan/zoom navigation ([#333](https://github.com/genome-spy/genome-spy/issues/333)) ([46f3e7b](https://github.com/genome-spy/genome-spy/commit/46f3e7b66bb120a026f51bf8213c1f110a73fc49)) by @tuner

## [0.70.0](https://github.com/genome-spy/genome-spy/compare/v0.69.1...v0.70.0) (2026-02-17)

### Bug Fixes

* **app:** fallback action labels for missing sample attributes ([17012e2](https://github.com/genome-spy/genome-spy/commit/17012e222ca3ea77b76c7a9cb0826e934667a8a4)) by @tuner
* **app:** improve multiselect blur and escape behavior ([0807328](https://github.com/genome-spy/genome-spy/commit/0807328a23e7d295751d529c25aecdfe8c5dac3c)) by @tuner
* **app:** indicate hidden view children in visibility menu ([70cc52c](https://github.com/genome-spy/genome-spy/commit/70cc52c598da1a9a28fb5453312c539fd930daef)) by @tuner
* **app:** make metadata def merges idempotent ([fc0cc8f](https://github.com/genome-spy/genome-spy/commit/fc0cc8f80bd474c2e33ea348dbb2eca8451bc831)) by @tuner
* **app:** polish metadata source import dialog alerts ([c95db04](https://github.com/genome-spy/genome-spy/commit/c95db0489afbf978bb4e84099c49e7ac45a00e8b)) by @tuner
* **app:** refresh metadata suggestions after source columns load ([a8da18d](https://github.com/genome-spy/genome-spy/commit/a8da18d3493412a91d04c919bcc974188c1bdf7e)) by @tuner
* **app:** respect cleared metadata group path and root defaults ([fc8eb81](https://github.com/genome-spy/genome-spy/commit/fc8eb816aeb01f7bc5de1025841cd12063fea534)) by @tuner
* **app:** restore metadata hierarchy in view settings menu ([c0a5584](https://github.com/genome-spy/genome-spy/commit/c0a558420649ccf076cd5c51904e077a11d0787e)) by @tuner
* **core:** honor reverse for WebGL scheme scales ([0801399](https://github.com/genome-spy/genome-spy/commit/0801399c6f21d7d34f08c109061460f3f7ff4bfa)), closes [#173](https://github.com/genome-spy/genome-spy/issues/173) by @tuner

### Features

* **app:** metadata sources for expression data and others ([#329](https://github.com/genome-spy/genome-spy/issues/329)) ([b650c60](https://github.com/genome-spy/genome-spy/commit/b650c60dc9cda698e0b18fbaf4926e68f54bc4fc)) by @tuner
* **app:** typeahead multiselect for better UX in metadata import ([#330](https://github.com/genome-spy/genome-spy/issues/330)) ([e127892](https://github.com/genome-spy/genome-spy/commit/e127892f6423dc0039778e99f34e118a1d93525f)) by @tuner

## [0.69.1](https://github.com/genome-spy/genome-spy/compare/v0.69.0...v0.69.1) (2026-02-12)

### Bug Fixes

* **core:** keep existing visualizations working with unordered dynamic opacity stops ([6bb11fa](https://github.com/genome-spy/genome-spy/commit/6bb11fa6e3c13ada8dd10ee8f0bf6815454687b9)) by @tuner

### Features

* **core:** special treatment for genomic coordinates in tooltips ([#328](https://github.com/genome-spy/genome-spy/issues/328)) ([eac9fff](https://github.com/genome-spy/genome-spy/commit/eac9fff82e0b33f620ad7eb2dd0256a4e04bb14f)) by @tuner

## [0.69.0](https://github.com/genome-spy/genome-spy/compare/v0.68.0...v0.69.0) (2026-02-12)

### Bug Fixes

* **app:** clear legacy visibility overrides on restore ([44fd563](https://github.com/genome-spy/genome-spy/commit/44fd563b9e23a498e323e8a0d86a6ee0e227e796)) by @tuner
* **app:** missing icon for "set value" param action ([324a955](https://github.com/genome-spy/genome-spy/commit/324a95532969911b7b121fbc0fa7f5d19c606e14)) by @tuner
* **core:** avoid rewriting synthesized locus secondary channels ([9fdd1be](https://github.com/genome-spy/genome-spy/commit/9fdd1bec1db53624a4dd5c7b9eab54725febd532)) by @tuner
* **core:** initialize lazy sources before binding expr refs ([2485e52](https://github.com/genome-spy/genome-spy/commit/2485e520279918f8e3deeebf9736d6b3a9760eb5)) by @tuner
* **core:** restore canonical schema type names for docs macro ([2d5109c](https://github.com/genome-spy/genome-spy/commit/2d5109c37a0f416181d0dba3156f7cd7da268cc9)) by @tuner

### Features

* **core:** add genome formatLocus helper ([6c35d0e](https://github.com/genome-spy/genome-spy/commit/6c35d0eaad126154b79a8b0522428651cf93cc28)) by @tuner
* **core:** add multiscale semantic zoom composition ([#326](https://github.com/genome-spy/genome-spy/issues/326)) ([8399ce5](https://github.com/genome-spy/genome-spy/commit/8399ce564f38a5f46f97e81f733945b4173ea213)), closes [#258](https://github.com/genome-spy/genome-spy/issues/258) by @tuner
* **core:** add tooltip context scaffolding ([64fd38a](https://github.com/genome-spy/genome-spy/commit/64fd38aaf941f285fb78770bcabb8f8559d8fda9)) by @tuner
* **core:** capitalize and rename tooltip coordinate labels ([d57c747](https://github.com/genome-spy/genome-spy/commit/d57c747d593c282f82f399aeccc992f5a296dd6e)) by @tuner
* **core:** derive genomic tooltip rows from encoders ([774c36e](https://github.com/genome-spy/genome-spy/commit/774c36e60dcdd9a29a332ad553d2bc00cc030839)) by @tuner
* **core:** extend tooltip handler context typing ([f4b559b](https://github.com/genome-spy/genome-spy/commit/f4b559b01665d9ebe7c1adefe64a6b1a60a8e918)) by @tuner
* **core:** preserve endpoint label order using field hints ([840bcb4](https://github.com/genome-spy/genome-spy/commit/840bcb462bf6d5de69285af053d3ad1de4caec84)) by @tuner
* **core:** render genomic tooltip rows before raw fields ([359e90d](https://github.com/genome-spy/genome-spy/commit/359e90d7c6d7f3b3acf93b1432e56d39169e9f4c)) by @tuner
* **core:** support expression-driven semantic zoom stops ([#327](https://github.com/genome-spy/genome-spy/issues/327)) ([ded0b00](https://github.com/genome-spy/genome-spy/commit/ded0b00b9d92be139556057809f96408075b49bf)) by @tuner
* **core:** support visibility override in imports ([0ec8570](https://github.com/genome-spy/genome-spy/commit/0ec85707c69348b63fb928bac726842485f596e5)), closes [#292](https://github.com/genome-spy/genome-spy/issues/292) by @tuner
* **core:** verify genomic source fields before hiding ([a00d200](https://github.com/genome-spy/genome-spy/commit/a00d2003a67b6b8b41386db19c81526230a68999)) by @tuner

### Performance Improvements

* **core:** cache tooltip linearization mappings per mark ([c2fee08](https://github.com/genome-spy/genome-spy/commit/c2fee0872ef4f1b0f22d0b6fdf35d96c427ebaf7)) by @tuner

## [0.68.0](https://github.com/genome-spy/genome-spy/compare/v0.67.0...v0.68.0) (2026-02-09)

### Bug Fixes

* **app:** close stale bookmark info boxes ([0353459](https://github.com/genome-spy/genome-spy/commit/03534590d847bae3aa985efa543ba496cbb87f07)) by @tuner
* **app:** escape dotted metadata field names ([b5e1314](https://github.com/genome-spy/genome-spy/commit/b5e131486821b5a095b73b6b9b15567a0d050281)) by @tuner
* **app:** layout size invalidation ([#316](https://github.com/genome-spy/genome-spy/issues/316)) ([e133f02](https://github.com/genome-spy/genome-spy/commit/e133f02c90503a4bb678bbd2f9d43ebb00c7b94d)) by @tuner
* **app:** prefill derived metadata scale ([cd66bd9](https://github.com/genome-spy/genome-spy/commit/cd66bd9bd6b34a17ba7ab19b339ee7a195a48121)) by @tuner
* **app:** primary dialog action behavior ([3fac120](https://github.com/genome-spy/genome-spy/commit/3fac1207a333b037aa76a4b7a602448f21e5ce17)) by @tuner
* **app:** reconfigure metadata color domains after restore ([2882684](https://github.com/genome-spy/genome-spy/commit/288268415f2bc846503015d43ca990cb2a777df3)) by @tuner
* **app:** sampleView content height ([10ca22f](https://github.com/genome-spy/genome-spy/commit/10ca22f1fc004954fbb01ff0107ba959b7f9c907)) by @tuner
* **app:** zero-length segment features in view attributes ([00de370](https://github.com/genome-spy/genome-spy/commit/00de3701b6c69f2d1605ca1c2986ff99cc04fba2)) by @tuner
* **core:** don't push domains on dataflow reset ([a43450b](https://github.com/genome-spy/genome-spy/commit/a43450bbdae8288fbffd16dda80bdb40771929ea)) by @tuner
* **core:** guard async tooltip updates ([d602af3](https://github.com/genome-spy/genome-spy/commit/d602af3be39c4aea1db807167c8108eb1cd5d6de)), closes [#319](https://github.com/genome-spy/genome-spy/issues/319) by @tuner
* **core:** guard flow node initialization ([3b135f1](https://github.com/genome-spy/genome-spy/commit/3b135f1a06f0824cc4688982a22555635b388bda)) by @tuner
* **core:** ignore duplicate graphics finalize ([4d92898](https://github.com/genome-spy/genome-spy/commit/4d928985197fa0a409ce2fb073a839f60f083910)) by @tuner
* **core:** repropagate collectors on lazy init ([eaf708c](https://github.com/genome-spy/genome-spy/commit/eaf708cd6a53641158d832a8dbf3f25e4cfc4e26)) by @tuner
* **core:** reset stack transform correctly ([803d23b](https://github.com/genome-spy/genome-spy/commit/803d23b71d051cb1398e20808148de34067193a2)) by @tuner
* **core:** skip domain animations before first render ([b78eefe](https://github.com/genome-spy/genome-spy/commit/b78eefe7c853ce9e52dae1fb921f26e22dfba8c9)) by @tuner
* **core:** surface tabix init errors ([ce603c0](https://github.com/genome-spy/genome-spy/commit/ce603c0a435e0ceb8e07be2a7d18d84f3ab6e258)), closes [#302](https://github.com/genome-spy/genome-spy/issues/302) by @tuner

### Features

* **app:** add derived metadata workflow for view attributes ([#317](https://github.com/genome-spy/genome-spy/issues/317)) ([d860206](https://github.com/genome-spy/genome-spy/commit/d86020626c4adfa7c994d83bf2a1798070a7d1ec)) by @tuner
* **app:** async intent pipeline with metadata readiness + bookmark recovery ([#318](https://github.com/genome-spy/genome-spy/issues/318)) ([266c505](https://github.com/genome-spy/genome-spy/commit/266c50544f36da8a1d5ffead73e887d89e66e229)) by @tuner
* **app:** box, scatter, and bar plots for exploratory analysis ([#315](https://github.com/genome-spy/genome-spy/issues/315)) ([62a6269](https://github.com/genome-spy/genome-spy/commit/62a62691e59f9a7a4b8fc62c9aed66be9f8c1570)) by @tuner
* **app:** clarify custom groups dialog ([63a6e00](https://github.com/genome-spy/genome-spy/commit/63a6e00f701a548d0772ad33ca08f2a954e2f783)) by @tuner
* **app:** integrate selections (point and brush) into provenance ([#322](https://github.com/genome-spy/genome-spy/issues/322)) ([e320437](https://github.com/genome-spy/genome-spy/commit/e320437cd13e6237c2b4cf0edf4a38393ea5ea8c)) by @tuner
* **app:** resolve aggregate intervals from active selections ([#323](https://github.com/genome-spy/genome-spy/issues/323)) ([903c0d5](https://github.com/genome-spy/genome-spy/commit/903c0d58014c36f9d35e5b3b59b2583d0b398778)) by @tuner
* **core:** concat separator rules ([df09b35](https://github.com/genome-spy/genome-spy/commit/df09b35b94dacd1ee10fae6bafb40d8f019540d0)), closes [#180](https://github.com/genome-spy/genome-spy/issues/180) by @tuner
* support multi-field search metadata channels ([766a5c5](https://github.com/genome-spy/genome-spy/commit/766a5c5954c9c1f8767f62d1a847048f467e5223)) by @tuner
* view selectors, scoped visibility, and selector validation ([#321](https://github.com/genome-spy/genome-spy/issues/321)) ([e211858](https://github.com/genome-spy/genome-spy/commit/e2118589337c0f192ceb13afbdc82b87d1d595da)) by @tuner

### Performance Improvements

* **app:** optimize `combineSampleMetadata` ([7482154](https://github.com/genome-spy/genome-spy/commit/7482154ecf55622c21f1585eb8e6384c261038e2)) by @tuner
* **app:** prevent unnecessary propagations in `mergeFacets` transform ([acce0c2](https://github.com/genome-spy/genome-spy/commit/acce0c2988a0a73d84a428b79741990180a39be3)) by @tuner
* **app:** remove unnecessary scale reconfiguration ([107fd36](https://github.com/genome-spy/genome-spy/commit/107fd364e0a84439edaca48986891b2e798d93db)) by @tuner
* **app:** skip unnecessary scale reconfiguration ([b2acff2](https://github.com/genome-spy/genome-spy/commit/b2acff27388cc22f5e13f405f2fad8b9b9768513)) by @tuner
* **app:** speed sample metadata updates ([04130d8](https://github.com/genome-spy/genome-spy/commit/04130d853a4d0e3c91677c7797600ced73304913)) by @tuner
* **app:** speed up sample layout rendering ([#313](https://github.com/genome-spy/genome-spy/issues/313)) ([a01dbce](https://github.com/genome-spy/genome-spy/commit/a01dbce17d07b3da1618787aedf81cfa3bf0ebb7)) by @tuner
* **app:** update only range of sampleGroupView when necessary ([2e573b9](https://github.com/genome-spy/genome-spy/commit/2e573b9aab23d7a8dacdd28ae8b66267dbb4207c)) by @tuner

## [0.67.0](https://github.com/genome-spy/genome-spy/compare/v0.66.1...v0.67.0) (2026-01-21)

### Bug Fixes

* **app:** restore visibility before data init ([281573e](https://github.com/genome-spy/genome-spy/commit/281573edc84749d136d48556e4ca46966d6021a8))
* **core:** align chrom/pos rewrite with mark encoding ([42b1d7f](https://github.com/genome-spy/genome-spy/commit/42b1d7ffe4e0e0608ba720fb72d509ebf1010224))
* **core:** keep categorical indices stable ([a88a189](https://github.com/genome-spy/genome-spy/commit/a88a1895d83ad652bd9a0c929bf0f52f4715f03d))

### Features

* **app:** interval-based sample actions ([#310](https://github.com/genome-spy/genome-spy/issues/310)) ([3c9fecc](https://github.com/genome-spy/genome-spy/commit/3c9fecc84f941d899c6d3202b672b6b344dc2487))
* **core:** lazy initialize hidden subtrees + stabilize categorical encoding ([#311](https://github.com/genome-spy/genome-spy/issues/311)) ([0455285](https://github.com/genome-spy/genome-spy/commit/0455285b0009bbc38be7e680ad3a51cde17620e7))

### Performance Improvements

* **core:** limit scale domain refresh ([397ca54](https://github.com/genome-spy/genome-spy/commit/397ca54c2480f39573de7adbc1c23737098e4e07))

## [0.66.1](https://github.com/genome-spy/genome-spy/compare/v0.66.0...v0.66.1) (2026-01-19)

**Note:** Version bump only for package root

## [0.66.0](https://github.com/genome-spy/genome-spy/compare/v0.65.0...v0.66.0) (2026-01-19)

### Bug Fixes

* **core:** set requestLayoutReflow earlier ([78f9765](https://github.com/genome-spy/genome-spy/commit/78f976588d1de2d51477ac03bb569cb7290c3fa9)) by @tuner
* resolve linting and TypeScript errors ([e20514d](https://github.com/genome-spy/genome-spy/commit/e20514d77a7a131c1866684b5ef7ffb442be5f3a)) by @tuner

### Features

* **app:** add scrollbar to SampleView ([#309](https://github.com/genome-spy/genome-spy/issues/309)) ([7bc9de1](https://github.com/genome-spy/genome-spy/commit/7bc9de1a1332ca2036de2bc464ea6ffdb0b6f1fc)) by @tuner
* **core:** dynamic container mutations for concat/layer views ([#307](https://github.com/genome-spy/genome-spy/issues/307)) ([f6fc957](https://github.com/genome-spy/genome-spy/commit/f6fc957ceed30bae139f83d44d4e534ef17586f2)) by @tuner

## [0.65.0](https://github.com/genome-spy/genome-spy/compare/v0.64.0...v0.65.0) (2026-01-14)

### Bug Fixes

* **app:** avoid identity selector for visibilities ([e3bbffe](https://github.com/genome-spy/genome-spy/commit/e3bbffe6009a899716ab3e04c574c7d72d1fb185)) by @tuner
* **app:** reset sample facet coords on render ([af2643a](https://github.com/genome-spy/genome-spy/commit/af2643a966e0fdedbacd2fb82791338e0b78c1b6)) by @tuner
* stabilize metadata titles and search init ([f4c0a8c](https://github.com/genome-spy/genome-spy/commit/f4c0a8c1687a4989a990996f103ee13c332162fd)) by @tuner

### Features

* **app:** enable "upload" of custom metadata ([#299](https://github.com/genome-spy/genome-spy/issues/299)) ([3089f97](https://github.com/genome-spy/genome-spy/commit/3089f97bea8ce100551b53ea46191baec6d9f3c2)) by @tuner
* **app:** highlight views when navigating view-visibility menu ([2a2c9b5](https://github.com/genome-spy/genome-spy/commit/2a2c9b516aba74f2277d25cd66fa18f671d7df30)) by @tuner

## [0.64.0](https://github.com/genome-spy/genome-spy/compare/v0.63.0...v0.64.0) (2025-11-27)

### Bug Fixes

* **core:** improve rendering of small text ([1f8a467](https://github.com/genome-spy/genome-spy/commit/1f8a467730db7472d68f04ff16e6b2396fe7aa50)), closes [#288](https://github.com/genome-spy/genome-spy/issues/288) by @tuner
* **core:** tooltip font size ([e796f73](https://github.com/genome-spy/genome-spy/commit/e796f73e67c6af608e752623ca67706155840127)) by @tuner

### Features

* event filters in point selections ([#293](https://github.com/genome-spy/genome-spy/issues/293)) ([25d22d0](https://github.com/genome-spy/genome-spy/commit/25d22d02e02d30374e87a634f0fb5e22f7976ce9)) by @tuner

### Performance Improvements

* **core:** reintroduce flat shading to avoid unnecessary interpolation ([bf3d087](https://github.com/genome-spy/genome-spy/commit/bf3d0873807ea3969d08b83485c93606ae24ab77)), closes [#248](https://github.com/genome-spy/genome-spy/issues/248) by @tuner

## [0.63.0](https://github.com/genome-spy/genome-spy/compare/v0.62.2...v0.63.0) (2025-06-27)

### Bug Fixes

* **core:** minWidth/minHeight in rect mark resulted in blurry rectangles in some cases ([8791019](https://github.com/genome-spy/genome-spy/commit/87910195801d689d31e8212b903be2fc7b077198)) by @tuner
* **core:** multi-point selection on Safari ([ec07b50](https://github.com/genome-spy/genome-spy/commit/ec07b502d32761d43301cb06b5a8d48e5ccbb4d8)) by @tuner

### Features

* **app:** add ellipsis menu button and move stuff there ([f857f9b](https://github.com/genome-spy/genome-spy/commit/f857f9b5b20418279c8c1d3cf753716f90aeee9c)) by @tuner
* **app:** make about dialog fancier ([941ed2d](https://github.com/genome-spy/genome-spy/commit/941ed2d404d0f143f0e68bb84ef94efe3bb8472d)) by @tuner
* **app:** save as PNG button ([#287](https://github.com/genome-spy/genome-spy/issues/287)) ([b15c304](https://github.com/genome-spy/genome-spy/commit/b15c304c1ff3f5326153022be4d6fda10d41565f)) by @tuner

## [0.62.2](https://github.com/genome-spy/genome-spy/compare/v0.62.1...v0.62.2) (2025-06-25)

### Bug Fixes

* **core:** conditional encoding in certain cases ([29e9adc](https://github.com/genome-spy/genome-spy/commit/29e9adc1d26d2376fcf8e01763f7ee1394fb538b)) by @tuner

## [0.62.1](https://github.com/genome-spy/genome-spy/compare/v0.62.0...v0.62.1) (2025-06-25)

### Bug Fixes

* **core:** empty interval selection with index or locus scales ([3dc437a](https://github.com/genome-spy/genome-spy/commit/3dc437afbe308edae6066c59735ce7ffcdf9b5ed)) by @tuner
* **core:** interval selection when both primary and secondary positional channel encode same field ([17d975b](https://github.com/genome-spy/genome-spy/commit/17d975b80cb240ea7a6e673a6d3641beb025f4de)) by @tuner

## [0.62.0](https://github.com/genome-spy/genome-spy/compare/v0.61.1...v0.62.0) (2025-06-25)

### Features

* **core:** accept ExprRef as `size` in `measureText` transform ([fbda439](https://github.com/genome-spy/genome-spy/commit/fbda439d646d0aaeccb2d9119d7db65e55eeeed6)) by @tuner
* **core:** support segment features in `filterScoredLabels` transform ([#286](https://github.com/genome-spy/genome-spy/issues/286)) ([5b35c54](https://github.com/genome-spy/genome-spy/commit/5b35c54a5f161ed83f1ac9b40fca87841f929d68)) by @tuner

### Performance Improvements

* **core:** optimize sorting in collector ([8f362d0](https://github.com/genome-spy/genome-spy/commit/8f362d014163f0bf3de3883e3d0bc56eec5093c6)) by @tuner
* **core:** optimize sorting in collector ([fef8291](https://github.com/genome-spy/genome-spy/commit/fef829163bc881a750e686c4a7e78d8be2078d4e)) by @tuner

## [0.61.1](https://github.com/genome-spy/genome-spy/compare/v0.61.0...v0.61.1) (2025-06-16)

### Bug Fixes

* **core:** zoom extent and geometric zoom ([8e469d3](https://github.com/genome-spy/genome-spy/commit/8e469d3aa28cf72858e86c28cad1313f6c232c3f)) by @

## [0.61.0](https://github.com/genome-spy/genome-spy/compare/v0.60.1...v0.61.0) (2025-06-16)

### Bug Fixes

* **app:** show each data field only once in the context menu ([8b88696](https://github.com/genome-spy/genome-spy/commit/8b88696af710376630de176dc3f68eed0c71ec7d)) by @tuner
* **core:** remove `console.log` from binnedIndex ([41c225c](https://github.com/genome-spy/genome-spy/commit/41c225c1c02dbc247c5c9d23f731d372cec28445)) by @tuner
* **core:** remove more console.logs in binnedIndex ([95baf95](https://github.com/genome-spy/genome-spy/commit/95baf950c216bcc97503537fcfe3e4e433b939fb)) by @tuner
* **core:** scale inside conditional encoding ([c2ddb7e](https://github.com/genome-spy/genome-spy/commit/c2ddb7e719d2a3647dae44829445b02a80240a9e)) by @tuner
* **core:** scale resolution on conditional convenience channels ([7eb2a87](https://github.com/genome-spy/genome-spy/commit/7eb2a8788855282963d9acdc8db9eb1aea913db2)) by @tuner
* **core:** silence erroneous warning about identical arrays in `mergeObjects` ([63b91b9](https://github.com/genome-spy/genome-spy/commit/63b91b95b5d4140d316e05877795fbfae734add6)) by @tuner
* **core:** wrong organism in refseqGene tooltips ([b3ee6af](https://github.com/genome-spy/genome-spy/commit/b3ee6af3a7a64ce964095ae7359dd157589f4664)), closes [#279](https://github.com/genome-spy/genome-spy/issues/279) by @tuner

### Features

* **core:** filter by interval selection ([7dfe326](https://github.com/genome-spy/genome-spy/commit/7dfe326b4c14bbd2c768f37fdfb606354bd69daa)) by @tuner

## [0.60.1](https://github.com/genome-spy/genome-spy/compare/v0.60.0...v0.60.1) (2025-06-12)

### Bug Fixes

* **core:** fixes a problem in brushing initiation introduced in an earlier fix ([4c7992d](https://github.com/genome-spy/genome-spy/commit/4c7992d5ba5c26337c666a9fcd99935c434c0105)) by @tuner

## [0.60.0](https://github.com/genome-spy/genome-spy/compare/v0.59.0...v0.60.0) (2025-06-12)

### Bug Fixes

* **core:** clear uniqueIdIndex in collector upon reset ([6dfdbe4](https://github.com/genome-spy/genome-spy/commit/6dfdbe4ea286e3069f8a453006f3f42a6ff3fe3a)) by @tuner
* **core:** don't drag selection with second  mouse button ([3f63c00](https://github.com/genome-spy/genome-spy/commit/3f63c001baab7f6db14c8e13bd997cbee423318b)) by @tuner
* **core:** flickering mouse cursor when brushing a new selection ([ea0d6db](https://github.com/genome-spy/genome-spy/commit/ea0d6db83f6b9111ed467e3916fb200e6e2aeb16)) by @tuner
* **core:** more click/selection behavior fixes ([fc8e01a](https://github.com/genome-spy/genome-spy/commit/fc8e01a9956df2b28d1c95f848a24401e6907806)) by @tuner
* **core:** prevent picking of elements under the selection rect ([58ccd7a](https://github.com/genome-spy/genome-spy/commit/58ccd7aaa8d8c14715fa86d7c1a975e674f817cf)) by @tuner
* **core:** sticky tooltip misbehavior when panning by dragging ([744f30e](https://github.com/genome-spy/genome-spy/commit/744f30e3bb3b55c3a3ff942f4d3e53512cab1de9)) by @tuner

### Features

* **core:** allows the array of source urls to be placed in a separate file ([998cfe4](https://github.com/genome-spy/genome-spy/commit/998cfe428e6ef04d28a83f9f60277c553e0eaddf)) by @tuner
* **core:** dblclick clears interval selection ([5094e65](https://github.com/genome-spy/genome-spy/commit/5094e65d9100d5ddd8d4db7b645db481a8087fb4)) by @tuner
* **core:** drop shadows for rect marks ([#282](https://github.com/genome-spy/genome-spy/issues/282)) ([866cc4e](https://github.com/genome-spy/genome-spy/commit/866cc4e4e94600ba8e1675ebb40144766f339a6e)) by @tuner
* **core:** hatched rectangles ([d8366e1](https://github.com/genome-spy/genome-spy/commit/d8366e1a521420e0b098d7ed4752b49fddec6389)), closes [#280](https://github.com/genome-spy/genome-spy/issues/280) by @tuner
* **core:** interval selection ([#281](https://github.com/genome-spy/genome-spy/issues/281)) ([200d280](https://github.com/genome-spy/genome-spy/commit/200d280517f66f086d6440dc61ec243b346f60e9)) by @tuner
* **core:** keep selected `point`s visible regardless of score-based semantic zoom ([5538df9](https://github.com/genome-spy/genome-spy/commit/5538df90988b90661c451389fcdef102728aa371)) by @tuner
* **core:** provide d3 `format` function in the expression language ([fff83eb](https://github.com/genome-spy/genome-spy/commit/fff83eba8703ee7742df5a6bb63da550848999f6)) by @tuner
* **core:** show measures in the selection rectangle ([edfd516](https://github.com/genome-spy/genome-spy/commit/edfd516cd9cec159d4040238a3f0fb16602ad289)) by @tuner
* **core:** sticky tooltips ([6bf7be4](https://github.com/genome-spy/genome-spy/commit/6bf7be4589ce9fc821d047c1dec12ef8bc7b2962)), closes [#86](https://github.com/genome-spy/genome-spy/issues/86) by @tuner

## [0.59.0](https://github.com/genome-spy/genome-spy/compare/v0.58.3...v0.59.0) (2025-02-13)

### Bug Fixes

* **core:** throw error if number of regex capture groups in regexFold is not one ([2641856](https://github.com/genome-spy/genome-spy/commit/26418568aa890c9b3ea17642ac6d42c590cd466a)), closes [#273](https://github.com/genome-spy/genome-spy/issues/273) by @tuner

### Features

* **app:** hide hidden metadata attributes from tooltip ([da73108](https://github.com/genome-spy/genome-spy/commit/da731085dcff148ae0c80add5cd840268e53aafe)) by @tuner
* **app:** hierarchical metadata attributes ([#274](https://github.com/genome-spy/genome-spy/issues/274)) ([dc4c483](https://github.com/genome-spy/genome-spy/commit/dc4c48321e59b925f868eda5090f6ba54a04e25b)) by @tuner

## [0.58.3](https://github.com/genome-spy/genome-spy/compare/v0.58.2...v0.58.3) (2024-12-20)

### Bug Fixes

* **app:** change the changed css file name, round 2 ([7e9cfc7](https://github.com/genome-spy/genome-spy/commit/7e9cfc79b93ce90e4b57e8b0dcb9e9b2af79d8e9)) by @tuner

## [0.58.2](https://github.com/genome-spy/genome-spy/compare/v0.58.1...v0.58.2) (2024-12-20)

### Bug Fixes

* **app:** change the changed css file name ([caf4a4c](https://github.com/genome-spy/genome-spy/commit/caf4a4cb07fb25e0a71ab305811188f8a174ce0b)) by @tuner

## [0.58.1](https://github.com/genome-spy/genome-spy/compare/v0.58.0...v0.58.1) (2024-12-10)

### Bug Fixes

* **core:** null values in tooltip ([e472345](https://github.com/genome-spy/genome-spy/commit/e472345574543b4715fdf48a8fd2d2909ec856ba))

## [0.58.0](https://github.com/genome-spy/genome-spy/compare/v0.57.0...v0.58.0) (2024-12-07)

### Bug Fixes

* **core:** add missing expression function `replace` ([66dd63e](https://github.com/genome-spy/genome-spy/commit/66dd63e3a5e7e000a9778519b997ed282d26d9f1)) by @tuner
* **core:** fix BamSource to work with new gmod/bam-js package ([7c64820](https://github.com/genome-spy/genome-spy/commit/7c648207d8fd95086bc40794d75b09d54ee694a6)) by @
* **core:** improve error messages ([bdeea93](https://github.com/genome-spy/genome-spy/commit/bdeea93084b5610e65ac26fd37a9fcb66e67e89f)) by @tuner

### Features

* **app:** highlight views in dataflow inspector ([b737634](https://github.com/genome-spy/genome-spy/commit/b7376341e3af37143fdb1be95ff03b3e5da27e54)) by @tuner
* **core:** add support for `vcf` files ([7f5b3a5](https://github.com/genome-spy/genome-spy/commit/7f5b3a561fc98646e4b4e8efed57a4101cb9a37b)) by @tuner
* **core:** show nested objects in tooltip ([b645cf9](https://github.com/genome-spy/genome-spy/commit/b645cf9b07b81b15b28ed0e63b3b66d42c9ca845)) by @tuner
* **playground:** add favicon ([dc07dec](https://github.com/genome-spy/genome-spy/commit/dc07decb010f10d48809765236c6b9b50b8eafe3)) by @tuner

## [0.57.0](https://github.com/genome-spy/genome-spy/compare/v0.56.1...v0.57.0) (2024-11-28)

### Bug Fixes

* **app:** extract sample ids from data when they are not specified explicitly ([b074ee3](https://github.com/genome-spy/genome-spy/commit/b074ee35ba4915910ad86a0e581ad41f89cb4306)) by @tuner
* **core:** show a more informative error on unknown chromosomes ([2c6582e](https://github.com/genome-spy/genome-spy/commit/2c6582ec6c016b4a8b18e48036c9598468a3b14b)) by @tuner
* **core:** show a useful error message when a scheme contains invalid colors ([7b637fb](https://github.com/genome-spy/genome-spy/commit/7b637fb9f4e32df65e94b94508d663c6f5e262ff)) by @tuner
* **playground:** file datatable styling ([18724bc](https://github.com/genome-spy/genome-spy/commit/18724bcf801e0c4b229d2a0a2dbd0d27e6d36981)) by @tuner

### Features

* **core:** throw error when accessing unknown data fields ([357f39b](https://github.com/genome-spy/genome-spy/commit/357f39b40c5cb9e8a0d6272513648fe07f486289)) by @tuner
* **playground:** add "Format code" tool button ([861c0c9](https://github.com/genome-spy/genome-spy/commit/861c0c90f5652090050322ef14510b9806ca0391)) by @tuner
* **playground:** format using prettier ([6be263d](https://github.com/genome-spy/genome-spy/commit/6be263d3d2152730296404afdc42e8e850d2de8d)) by @tuner
* **playground:** resizeable panels ([a192431](https://github.com/genome-spy/genome-spy/commit/a1924310d53777f9f74a5bffb666c4295ea0f99b)) by @tuner

## [0.56.1](https://github.com/genome-spy/genome-spy/compare/v0.56.0...v0.56.1) (2024-08-21)

### Bug Fixes

* **core:** selection config wasn't always handled properly ([c2dbbc8](https://github.com/genome-spy/genome-spy/commit/c2dbbc85505886f71a0fbfbe8079774dae32b90f)) by @tuner

## [0.56.0](https://github.com/genome-spy/genome-spy/compare/v0.55.0...v0.56.0) (2024-08-20)

### Features

* multi-point selection ([#264](https://github.com/genome-spy/genome-spy/issues/264)) ([0e9c1bd](https://github.com/genome-spy/genome-spy/commit/0e9c1bd4a7f95ac24e2c62a5a22d41cf16f77cfd)) by @tuner

## [0.55.0](https://github.com/genome-spy/genome-spy/compare/v0.54.0...v0.55.0) (2024-08-12)

### Features

* dataflow inspector ([#262](https://github.com/genome-spy/genome-spy/issues/262)) ([1d6a6bf](https://github.com/genome-spy/genome-spy/commit/1d6a6bf45732cb959fc644e78c50e3a9e0290051)) by @tuner

## [0.54.0](https://github.com/genome-spy/genome-spy/compare/v0.53.1...v0.54.0) (2024-08-06)

### Bug Fixes

* incorrect grid lines when `"excluded"` scale and axis resolutions are used ([a09719f](https://github.com/genome-spy/genome-spy/commit/a09719f21f3760d7b05b1a60639276f6bc820564))

### Features

* **core:** add aggregate functions to `"aggregate"`transform ([a73d229](https://github.com/genome-spy/genome-spy/commit/a73d229bdbfa1aa7e4c782d329c301035e88d0b5))

## [0.53.1](https://github.com/genome-spy/genome-spy/compare/v0.53.0...v0.53.1) (2024-05-16)

### Bug Fixes

* **core:** minify favicon svg and remove namespaced attributes ([e9a3619](https://github.com/genome-spy/genome-spy/commit/e9a3619fe52dc3264a195f68ae81978444ffdf18)) by @tuner

## [0.53.0](https://github.com/genome-spy/genome-spy/compare/v0.52.0...v0.53.0) (2024-05-16)

### Bug Fixes

* **core:** `filterScoredLabels` transform sometimes failed to generate data, missing gene symbols ([40a7dc2](https://github.com/genome-spy/genome-spy/commit/40a7dc29e5b42b84dc6ac0f4228094e2d9c571c4)), closes [#252](https://github.com/genome-spy/genome-spy/issues/252) by @tuner
* **core:** fix stack overflow in `setupCloner` ([fad696f](https://github.com/genome-spy/genome-spy/commit/fad696f14edc93bbcd9529790af9a3219f0b83c5)) by @tuner
* **core:** handle format's responseType in `UrlSource` ([14d6609](https://github.com/genome-spy/genome-spy/commit/14d660936e6e2a25135bf2ce1b4b3d35d01fed88)) by @tuner
* **react-component:** fix typing issues, building, dependencies, etc ([3389e5c](https://github.com/genome-spy/genome-spy/commit/3389e5c7e44bcb09fe267787e4dd99e942c90f79)) by @tuner

### Features

* **react-component:** add initial component ([#255](https://github.com/genome-spy/genome-spy/issues/255)) ([f676ff6](https://github.com/genome-spy/genome-spy/commit/f676ff634922971f728040e2952a45bd57cd2fce)) by @trentfridey

### Performance Improvements

* **core:** create new cloners for batches only when the data objects' shape changes ([2eeb9c3](https://github.com/genome-spy/genome-spy/commit/2eeb9c34f28361e15f44f0b12413155bb4f2ddaa)) by @tuner

## [0.52.0](https://github.com/genome-spy/genome-spy/compare/v0.51.0...v0.52.0) (2024-04-26)

### Bug Fixes

* **app:** actions were invoked twice when a focused OK button was activated using Enter key ([5609151](https://github.com/genome-spy/genome-spy/commit/56091516dab1612fc3e8e732fef695eec25f4cc1))
* **app:** paragraphs margins in bookmark descriptions ([42b30cf](https://github.com/genome-spy/genome-spy/commit/42b30cfbb7a708a72fa46cb9c07f922efb426a24))
* **app:** styling of the collapse button in bookmark tour ([817e434](https://github.com/genome-spy/genome-spy/commit/817e434585b12173db1807700124764d7ce36bd6))
* **core:** automatically append slash to baseUrls in the view spec ([5834209](https://github.com/genome-spy/genome-spy/commit/5834209e67698d173938f7c922db820210fdf193))
* **core:** bundle the genome assemblies into the JavaScript library ([80d1645](https://github.com/genome-spy/genome-spy/commit/80d16453260546979675dfcdd9ab5b1ff7649e23))

### Features

* **core:** publish view `width` and `height` as parameters ([fa8a2bc](https://github.com/genome-spy/genome-spy/commit/fa8a2bc3f2a9cac1dc15b4591a87219be25fdce1))

## [0.51.0](https://github.com/genome-spy/genome-spy/compare/v0.50.2...v0.51.0) (2024-03-26)

### Bug Fixes

* **app:** don't show views with non-configurable visibility in the menu ([4dc6165](https://github.com/genome-spy/genome-spy/commit/4dc61656a4a282ede59d535db6c4d8faf67c9521))

### Features

* **app:** new action for creating custom groups based on categorical metadata attributes ([14c8640](https://github.com/genome-spy/genome-spy/commit/14c864097409a02e1a2e0581bdb271fd2d804481))

## [0.50.2](https://github.com/genome-spy/genome-spy/compare/v0.50.1...v0.50.2) (2024-03-22)

### Bug Fixes

* **core:** data source merging in flowOptimizer ([854492a](https://github.com/genome-spy/genome-spy/commit/854492a6c15f79a4c4e359799cfaa6c97ffb4588))
* **core:** don't override `baseUrl` when importing views using a url ([d08bce8](https://github.com/genome-spy/genome-spy/commit/d08bce8e68def1cd47dd7ac7d2be8bac32f3e6fb))
* **core:** missing padding when the root view didn't fill the whole container ([32b9b6d](https://github.com/genome-spy/genome-spy/commit/32b9b6dc48f3732e81832bc4001e553867aaf484)), closes [#250](https://github.com/genome-spy/genome-spy/issues/250)
* **core:** randomly missing axes ([7d27354](https://github.com/genome-spy/genome-spy/commit/7d27354ffb8b3715ec943d9eb51906a3e2b948d9))

## [0.50.1](https://github.com/genome-spy/genome-spy/compare/v0.50.0...v0.50.1) (2024-03-14)

### Bug Fixes

* **core:** canvas sizing when it doesn't fill the whole container ([393cab5](https://github.com/genome-spy/genome-spy/commit/393cab50501f6c868120d4d40f5ea25316e3416c))
* **core:** clipped tooltip ([e48ad69](https://github.com/genome-spy/genome-spy/commit/e48ad698975bf7925750c6e4e91e06fcaeb21f30))
* **core:** silence the "mark has no data" error ([30b251b](https://github.com/genome-spy/genome-spy/commit/30b251b7d526d8de03a4d5aaae0b8f087f729f39)), closes [#247](https://github.com/genome-spy/genome-spy/issues/247)

## [0.50.0](https://github.com/genome-spy/genome-spy/compare/v0.49.0...v0.50.0) (2024-03-08)

### Bug Fixes

* **core:** `"link"` mark's other endpoint didn't quite reach the target ([fc10bff](https://github.com/genome-spy/genome-spy/commit/fc10bff3502eae93135f6c7f3082a86f207bac9d))
* **core:** domain extraction when using bar charts ([75c15c4](https://github.com/genome-spy/genome-spy/commit/75c15c4f8bd61e18c4d6388164f01d8aae8da2ae))
* **core:** fieldDef typings, allow multiple conditions in ValueDefs ([130b5c8](https://github.com/genome-spy/genome-spy/commit/130b5c8f971b0791a5ad4c90ab0bad2c041694d7))
* **core:** improve antialiasing of text and link marks ([5feda3f](https://github.com/genome-spy/genome-spy/commit/5feda3f1ca8924500750c45d85afc3a997e83709))
* **core:** mark property typings, more accurate JSON schema ([fb46978](https://github.com/genome-spy/genome-spy/commit/fb469784131fe74f12d0a611c0e54336768a2df2))
* **core:** point selections when tooltip is disabled ([aad6b33](https://github.com/genome-spy/genome-spy/commit/aad6b33a3f9a04f9d5d8b6593de02bc656fa4c1d))
* **core:** precision issue when zooming a scale with a transition animation ([a474eaf](https://github.com/genome-spy/genome-spy/commit/a474eaf38ddc6d79bffd0605d1cce7de380a260d))
* **core:** rounding of viewport clipping coords ([30f9a21](https://github.com/genome-spy/genome-spy/commit/30f9a21f4863158af1b602c78c2b6600a88fc9ae))

### Features

* **core:** support `minPickingSize` in `"point"` mark ([09a478a](https://github.com/genome-spy/genome-spy/commit/09a478ac46929bfacdca53a4ce9298969b6542ff))

## [0.49.0](https://github.com/genome-spy/genome-spy/compare/v0.48.2...v0.49.0) (2024-03-06)

### Bug Fixes

* **core:** improve font manager error messages ([b04bb9e](https://github.com/genome-spy/genome-spy/commit/b04bb9e5be80423d9afd79ed5c95ad33da33348c))

### Features

* **core:** point selections and conditional encoding ([#245](https://github.com/genome-spy/genome-spy/issues/245)) ([864b070](https://github.com/genome-spy/genome-spy/commit/864b070baad0b386071dae33a8022674af119f91))

## [0.48.2](https://github.com/genome-spy/genome-spy/compare/v0.48.1...v0.48.2) (2024-02-22)

### Bug Fixes

* **core:** 32 instead of 24 bits for uniqueId in picking ([7ae8b7c](https://github.com/genome-spy/genome-spy/commit/7ae8b7c31817746251cdb2c5fdd211a2abd86ffe)), closes [#218](https://github.com/genome-spy/genome-spy/issues/218)

### Performance Improvements

* **core:** improve picking and tooltip performance ([#243](https://github.com/genome-spy/genome-spy/issues/243)) ([17e92fc](https://github.com/genome-spy/genome-spy/commit/17e92fc4486406732b25b2c74a79a6ff3a7ec8ce))

## [0.48.1](https://github.com/genome-spy/genome-spy/compare/v0.48.0...v0.48.1) (2024-02-20)

### Bug Fixes

* **core:** also handle `y` direction in drag-to-pan inertia ([88f53e8](https://github.com/genome-spy/genome-spy/commit/88f53e8d194ec9225a9384e83b2db37642846223))
* **core:** categorical data in `"link"` mark misbehaved ([14a4d8d](https://github.com/genome-spy/genome-spy/commit/14a4d8d99c822d45b142a47f5016808e55949f73)), closes [#231](https://github.com/genome-spy/genome-spy/issues/231)
* **core:** rect mark's corner radius ([42af3a6](https://github.com/genome-spy/genome-spy/commit/42af3a6f9cf2247f509c2d2c20447da84f10cd01))

## [0.48.0](https://github.com/genome-spy/genome-spy/compare/v0.47.0...v0.48.0) (2024-02-20)

### Features

* **core:** add inertia to drag-to-pan interaction ([#240](https://github.com/genome-spy/genome-spy/issues/240)) ([8b00907](https://github.com/genome-spy/genome-spy/commit/8b00907ec3d970165f7808da00977a911fc6bb59))

## [0.47.0](https://github.com/genome-spy/genome-spy/compare/v0.46.1...v0.47.0) (2024-02-16)

### Bug Fixes

* **app:** don't activate search field using shortcut when focus is in another input field ([d5a72fc](https://github.com/genome-spy/genome-spy/commit/d5a72fcee64f1f3a422d36c3328abc2a449d0dee))
* **core:** improve mouse wheel inertia ([5dc308c](https://github.com/genome-spy/genome-spy/commit/5dc308c426c08f588ef76acb712d1bc8c300220c)), closes [#166](https://github.com/genome-spy/genome-spy/issues/166)
* **core:** scale padding ([a1e6a0e](https://github.com/genome-spy/genome-spy/commit/a1e6a0ea7320b45044a333ff4e226e057719294b))
* **core:** use `JSON.stringify` in facetCoords InternMap ([e0e195a](https://github.com/genome-spy/genome-spy/commit/e0e195a95451daf4db66a2ea016bdabb1c98fe62))
* **core:** vertexArrayObject issue ([3c71c7e](https://github.com/genome-spy/genome-spy/commit/3c71c7ea5c932328664216f4b89accdaacd82b7d))

### Features

* **core:** `zoomLevel` param ([79eb70c](https://github.com/genome-spy/genome-spy/commit/79eb70c0549c44013747324b2c5771f2b5e27d5f))
* **core:** add `powerPreference` to embed options ([f3af4a0](https://github.com/genome-spy/genome-spy/commit/f3af4a04c759eab992f362ab02644d94ed819da9))
* **core:** lerp-smoothed scrollbar animation ([#238](https://github.com/genome-spy/genome-spy/issues/238)) ([971c4a5](https://github.com/genome-spy/genome-spy/commit/971c4a546f0e19554aa3288984c48fc56a79982d)), closes [#166](https://github.com/genome-spy/genome-spy/issues/166)
* **core:** support `"text"`, `"number"`, and `"color"` in param input bindings ([1820427](https://github.com/genome-spy/genome-spy/commit/1820427e406655f8cd5a00bc7dc7e0f4bf78bb42))

### Performance Improvements

* **core:** improve picking (hover, click) performance ([a3a6889](https://github.com/genome-spy/genome-spy/commit/a3a68898c9aa79ab378b8ed666d4ec56d7477848))

## [0.46.1](https://github.com/genome-spy/genome-spy/compare/v0.46.0...v0.46.1) (2024-02-13)

### Bug Fixes

* **app:** `mergeFacets` transform correctly updates data-based domains ([7a3f5d5](https://github.com/genome-spy/genome-spy/commit/7a3f5d59f2bb2197f75a363b6ebc3a992b901b4e))
* **app:** `sampleCount` in `mergeFacets` had an incorrect value at certain circumstances ([d2ae3f0](https://github.com/genome-spy/genome-spy/commit/d2ae3f0eb1884adeafecc96c92bcc911739fbacf))
* **core:** param scopes in `formula` and `filter` transforms ([4a4c3f3](https://github.com/genome-spy/genome-spy/commit/4a4c3f305a6b9b23ac2a99cc367a401e41581a81))

### Performance Improvements

* **app:** don't propagate twice in `mergeFacets` transform when the provenance state is navigated ([b09cdc9](https://github.com/genome-spy/genome-spy/commit/b09cdc9988fa4c9963c4a7a55ca9bddde156c204))
* **core:** optimize `coverage` transform a bit ([25c7375](https://github.com/genome-spy/genome-spy/commit/25c737519f9ab0de06de6d8a2e95aee2572f3f5c))

## [0.46.0](https://github.com/genome-spy/genome-spy/compare/v0.45.0...v0.46.0) (2024-02-12)

### Bug Fixes

* **app:** `aggregateSamples` without an extra layer ([413b32e](https://github.com/genome-spy/genome-spy/commit/413b32e8b61f6c7e243b42b48d8ad2f6647bba28)), closes [#233](https://github.com/genome-spy/genome-spy/issues/233)
* **core:** allow `undefined` in expressions ([d2334c9](https://github.com/genome-spy/genome-spy/commit/d2334c96b8bfeaf3e4afd31a6c9a9982f30c91ce))
* **core:** properly reset RangeMap entries when Collector receives an empty dataset ([494423f](https://github.com/genome-spy/genome-spy/commit/494423f5323481deb5848d7a3391e743cced651c))

### Features

* **core:** change the way import params are defined ([17d4e05](https://github.com/genome-spy/genome-spy/commit/17d4e0512f5b02d322744d0216448af9ea924c4b))
* **core:** import templates defined within the specification ([6877b15](https://github.com/genome-spy/genome-spy/commit/6877b1592afea0d61e4890c7760cb9c9cdf3d932))
* **core:** show error indicator for failed lazy data loading ([74248c7](https://github.com/genome-spy/genome-spy/commit/74248c70001fab1b599a3c6008215715ee2669bf))
* **core:** show loading indicator for `UrlSource` ([1b583fe](https://github.com/genome-spy/genome-spy/commit/1b583fe99025e89c7160c83e29556c252d437183))
* **core:** support params in filter and formula transforms ([11d9626](https://github.com/genome-spy/genome-spy/commit/11d9626d60dbe400ed4e280bedeff796759e223c))

## [0.45.0](https://github.com/genome-spy/genome-spy/compare/v0.44.0...v0.45.0) (2024-02-08)

### Bug Fixes

* **app:** show params in the view-settings menu only if there are bindings ([036fd40](https://github.com/genome-spy/genome-spy/commit/036fd40bbbf98b60e63bb9bc101cc60ba4e9af71))
* **core:** exprRef in view title ([cede00e](https://github.com/genome-spy/genome-spy/commit/cede00e3e7b2cbacbce71e8661f831b72d1d946d))

### Features

* **core:** more ExprRefs to `"text"` mark properties ([732f264](https://github.com/genome-spy/genome-spy/commit/732f26440f4db6b772b55dc9e0878829de5f41ac))
* **core:** parameterized imports ([d9d8ec7](https://github.com/genome-spy/genome-spy/commit/d9d8ec72b2d2af0264e32683386d0e2108f59665)), closes [#56](https://github.com/genome-spy/genome-spy/issues/56)
* **core:** support ExprRefs in `inwardStroke` and `fillGradientStrength` props of `"point"` mark ([45727a5](https://github.com/genome-spy/genome-spy/commit/45727a540e054f4e2caf16633eba21652fe9451d))
* **core:** support ExprRefs in `semanticZoomFraction` property ([5961c1e](https://github.com/genome-spy/genome-spy/commit/5961c1eb0553ded24291679c1c61f7e2ffcca30a))
* **core:** support ExprRefs in BigBed and BigWig data sources ([b8681dd](https://github.com/genome-spy/genome-spy/commit/b8681dda4be242737b1195192894ea51fb0ffcf8))
* remove `sampleFacetPadding` property and the special handling of point sizes ([7121a7e](https://github.com/genome-spy/genome-spy/commit/7121a7eace30e65531dbe039edc157c3a568ffad))
* scoped parameters ([#235](https://github.com/genome-spy/genome-spy/issues/235)) ([975fe29](https://github.com/genome-spy/genome-spy/commit/975fe29a8dd3e868f63946fcd9bf4937faaa3176))
* support ExprRefs in `url` and `sequence` data sources ([58dad1c](https://github.com/genome-spy/genome-spy/commit/58dad1cf18ac424fca2a9ddff2780b2518079866))

## [0.44.0](https://github.com/genome-spy/genome-spy/compare/v0.43.3...v0.44.0) (2024-01-30)

### Bug Fixes

* **core:** fix a bug introduced in the previous fix ([b650b94](https://github.com/genome-spy/genome-spy/commit/b650b94020fb6e1fb4e687d828dc42b4ae9b4004))
* **core:** improve windowed lazy data loading logic ([7d9028e](https://github.com/genome-spy/genome-spy/commit/7d9028e947290684e24407275228dca0fd83dce5)), closes [#221](https://github.com/genome-spy/genome-spy/issues/221)

### Features

* **core:** allow scale ranges to be specified using parameters ([#228](https://github.com/genome-spy/genome-spy/issues/228)) ([caf3b68](https://github.com/genome-spy/genome-spy/commit/caf3b68c9a60d3670c9414158573405e7a0066d5))
* **core:** parameter-driven mark properties ([#227](https://github.com/genome-spy/genome-spy/issues/227)) ([2af6d35](https://github.com/genome-spy/genome-spy/commit/2af6d35c9da55bea71b18070334e8867561ec6a7))
* **core:** support `expr`s in `datum`s in `ChannelDef`s ([7099b04](https://github.com/genome-spy/genome-spy/commit/7099b044140767b44e2414d09374804f054092a7)), closes [#205](https://github.com/genome-spy/genome-spy/issues/205)

## [0.43.3](https://github.com/genome-spy/genome-spy/compare/v0.43.2...v0.43.3) (2024-01-22)

### Bug Fixes

* **app:** always propagate `complete` in `mergeFacets` ([427cebe](https://github.com/genome-spy/genome-spy/commit/427cebe98f6858894a5a6f272fefebe5bbb60d00))

### Performance Improvements

* **core:** stupid fast bed parser ([b5b0776](https://github.com/genome-spy/genome-spy/commit/b5b0776e13264aac71ee6741b926f690d64a21fb))

## [0.43.2](https://github.com/genome-spy/genome-spy/compare/v0.43.1...v0.43.2) (2024-01-19)

### Bug Fixes

* **core:** flush queue in `coverage` transform before each facet batch ([19b3246](https://github.com/genome-spy/genome-spy/commit/19b3246fd16f15b1c1d51a2391dd78650c760715))

### Performance Improvements

* **core:** optimize the custom bed parser ([1112e53](https://github.com/genome-spy/genome-spy/commit/1112e53e20d6b131ee9ec3366926a42708f755c8))
* **core:** use callback, not iterator in `kWayMerge` ([361213a](https://github.com/genome-spy/genome-spy/commit/361213a3f84bfa048093baa5cb79f4a54b8ebfb4))

## [0.43.1](https://github.com/genome-spy/genome-spy/compare/v0.43.0...v0.43.1) (2024-01-18)

### Performance Improvements

* **core:** implement an optimized bed parser ([c1d1067](https://github.com/genome-spy/genome-spy/commit/c1d106789710ef8ff795b65afc9a8bc2d2d51b36))
* **core:** improve ´rect´ mark performance, add even more unrolling ([6b9e7c9](https://github.com/genome-spy/genome-spy/commit/6b9e7c9fb0a0a2a2e25496fff293fe1b6249507c))
* **core:** use `Uint16Array` for categorical vertex arrays ([1e3a9c7](https://github.com/genome-spy/genome-spy/commit/1e3a9c737873bde4de9ca848f14109c7c7f5b43f))
* **core:** use `Uint32Array` as vertex buffer for `index` and `locus` scale ([#224](https://github.com/genome-spy/genome-spy/issues/224)) ([85f54a3](https://github.com/genome-spy/genome-spy/commit/85f54a38b466d26b4f96c1a5eef6b8b659e81a68))

## [0.43.0](https://github.com/genome-spy/genome-spy/compare/v0.42.2...v0.43.0) (2024-01-16)

### Features

* **core:** allow disabling sorting and indexing the data by `x` channel ([2899241](https://github.com/genome-spy/genome-spy/commit/2899241e203e33fe51811ccb5878adcd0ab6b240))

### Performance Improvements

* **core:** don't use `d3-array`'s `group` to group facets. Its slow ([01f7b01](https://github.com/genome-spy/genome-spy/commit/01f7b019b5557a8e2e09517cbc809579fbfae904))
* **core:** more unrolling to `arrayBuilder` ([7f2d130](https://github.com/genome-spy/genome-spy/commit/7f2d130f040fe3675acd3b9968a9f5459b0b6949))
* **core:** optimize `regexFold` transform ([2386137](https://github.com/genome-spy/genome-spy/commit/2386137236c89e884add20804502fa2d308e1417))

## [0.42.2](https://github.com/genome-spy/genome-spy/compare/v0.42.1...v0.42.2) (2024-01-12)

### Performance Improvements

* **core:** also deduplicate vertex buffers when discretizing scale is used ([97cf3e5](https://github.com/genome-spy/genome-spy/commit/97cf3e50d4f8e6833bf94d48f63d3e46290e1183))

## [0.42.1](https://github.com/genome-spy/genome-spy/compare/v0.42.0...v0.42.1) (2024-01-12)

### Performance Improvements

* **core:** add caching to indexer (of categorical values) ([6e0734c](https://github.com/genome-spy/genome-spy/commit/6e0734c498e373c3bb762c7061ec262278a455aa))
* **core:** deduplicate vertex buffers that share the same quantitative field ([118196d](https://github.com/genome-spy/genome-spy/commit/118196d9b9d055092ad675b9167e35125636fb90))
* **core:** use `gl_VertexID` to calculate rect corners ([26cdf4b](https://github.com/genome-spy/genome-spy/commit/26cdf4b98e76ef389e97842f997de5d5bcffdaaf))

## [0.42.0](https://github.com/genome-spy/genome-spy/compare/v0.41.0...v0.42.0) (2024-01-11)

### Bug Fixes

* **core:** disable binned vertex indexing if data are unordered ([3309919](https://github.com/genome-spy/genome-spy/commit/33099191392c0d90827cf1a6d76de0635798d40e)), closes [#142](https://github.com/genome-spy/genome-spy/issues/142)
* **core:** observe `devicePixelRatio` and rerender when it changes ([3df60cd](https://github.com/genome-spy/genome-spy/commit/3df60cda67e3b632579c7b84032673d9a5e61a7f)), closes [#208](https://github.com/genome-spy/genome-spy/issues/208)

### Features

* **core:** add better debouncing configuration to lazy data sources ([57dcba9](https://github.com/genome-spy/genome-spy/commit/57dcba996060f49f3f706cf190fe83ad9979797f)), closes [#204](https://github.com/genome-spy/genome-spy/issues/204)
* **core:** throw an error if regex in `regexFold` transform does not match any column ([ef7bee7](https://github.com/genome-spy/genome-spy/commit/ef7bee7ba48ac2d13712d496fde589d3d12b9e42))
* **core:** visual indicator for lazy-loading status ([cb59657](https://github.com/genome-spy/genome-spy/commit/cb596574d1283f056625f73c4d30e715b84bc703)), closes [#157](https://github.com/genome-spy/genome-spy/issues/157)

### Performance Improvements

* **core:** remove unnecessary `bindVertexArray` call in `"link"` mark ([b6b71f3](https://github.com/genome-spy/genome-spy/commit/b6b71f3815120ab518ea5f5b653d661266d4517d))
* **core:** use `ext.drawArraysInstancedBaseInstanceWEBGL` in `"link"` mark ([1de9e18](https://github.com/genome-spy/genome-spy/commit/1de9e1844a0bc23117f4ed82e781618f5a4deb1c)), closes [#214](https://github.com/genome-spy/genome-spy/issues/214)

## [0.41.0](https://github.com/genome-spy/genome-spy/compare/v0.40.0...v0.41.0) (2023-12-20)

### Features

* experimental param-driven mark properties ([#212](https://github.com/genome-spy/genome-spy/issues/212)) ([2a3bda5](https://github.com/genome-spy/genome-spy/commit/2a3bda539d073ed4c887f1b074486fc48deb3c88))

## [0.40.0](https://github.com/genome-spy/genome-spy/compare/v0.39.0...v0.40.0) (2023-12-18)

### Bug Fixes

* **core:** fix locus/index scale precision issue on macOS Sonoma ([8a6c934](https://github.com/genome-spy/genome-spy/commit/8a6c93496942b29c9d588d9d62a7687f5d31c0c1))

### Features

* **core:** add new `"link"` mark props: `maxChordLength` and `arcFadingDistance` ([d72de62](https://github.com/genome-spy/genome-spy/commit/d72de62d97cdfdf9b85d5b607855247c776acd3e))

## [0.39.0](https://github.com/genome-spy/genome-spy/compare/v0.38.0...v0.39.0) (2023-12-12)

### Bug Fixes

* **app:** sample faceting in `"link"` mark ([33a9a5f](https://github.com/genome-spy/genome-spy/commit/33a9a5f39c48e9cd27c0e1b3d9ab4b7b8dce995d)), closes [#198](https://github.com/genome-spy/genome-spy/issues/198)

### Features

* **core:** add `minPickingSize` prop to `link` mark ([fac1fbd](https://github.com/genome-spy/genome-spy/commit/fac1fbd8f06f28a1e081b969853c0aacaa6f23e3)), closes [#84](https://github.com/genome-spy/genome-spy/issues/84)
* **core:** clamp `"link"` mark's apex to viewport edge ([4c26e3a](https://github.com/genome-spy/genome-spy/commit/4c26e3a6b6894dc33d197fb6184096f8c23d24c7)), closes [#206](https://github.com/genome-spy/genome-spy/issues/206)
* **core:** more shapes and props for the `"link"` mark ([7e99459](https://github.com/genome-spy/genome-spy/commit/7e994599117520055521eee307cc9d41eded3b77)), closes [#199](https://github.com/genome-spy/genome-spy/issues/199)
* **core:** new `"tick-up"`, `"tick-right"`, etc. point shapes ([bd4c92d](https://github.com/genome-spy/genome-spy/commit/bd4c92dac14fad4657948af935711eecbfa6611d)), closes [#196](https://github.com/genome-spy/genome-spy/issues/196)

## [0.38.0](https://github.com/genome-spy/genome-spy/compare/v0.37.4...v0.38.0) (2023-11-24)

### Bug Fixes

* better error message when an app spec is loaded with core package ([193be81](https://github.com/genome-spy/genome-spy/commit/193be81f68e2b147cb1b314138d9048163d521a4)), closes [#171](https://github.com/genome-spy/genome-spy/issues/171)
* **playground:** oscillating sizes when panel layout is changed ([1d60d43](https://github.com/genome-spy/genome-spy/commit/1d60d43d884e65c507236a2fee038fd0a7d0d844)), closes [#186](https://github.com/genome-spy/genome-spy/issues/186)

### Features

* **core:** viewportWidth/Height and scrollbars ([#194](https://github.com/genome-spy/genome-spy/issues/194)) ([8a51b77](https://github.com/genome-spy/genome-spy/commit/8a51b778ddabd9ded2e35e934b668ed8cb8a775f))

## [0.37.4](https://github.com/genome-spy/genome-spy/compare/v0.37.3...v0.37.4) (2023-11-07)

### Bug Fixes

* **core:** `import.meta.env.DEV` failed with webpack ([bdb0709](https://github.com/genome-spy/genome-spy/commit/bdb07096979aa3071fd8cf1d7e79cf96e83a697a))

## [0.37.3](https://github.com/genome-spy/genome-spy/compare/v0.37.2...v0.37.3) (2023-11-07)

### Bug Fixes

* **core:** global object was broken in expressions ([c8ece1d](https://github.com/genome-spy/genome-spy/commit/c8ece1d8f3883aed29c01d301d47b06bf1b613a8))

## [0.37.2](https://github.com/genome-spy/genome-spy/compare/v0.37.1...v0.37.2) (2023-09-29)

**Note:** Version bump only for package root

## [0.37.1](https://github.com/genome-spy/genome-spy/compare/v0.37.0...v0.37.1) (2023-09-28)

**Note:** Version bump only for package root

## [0.37.0](https://github.com/genome-spy/genome-spy/compare/v0.36.1...v0.37.0) (2023-09-28)

### Features

* **core:** version bump ([3b53d1e](https://github.com/genome-spy/genome-spy/commit/3b53d1ee1ffa745c11bcdb409701aeda7f0e1f65))

## [0.36.1](https://github.com/genome-spy/genome-spy/compare/v0.36.0...v0.36.1) (2023-08-28)

### Bug Fixes

* **core:** update scale domains when container view has shared scale but independent (dynamic) data ([6b551a3](https://github.com/genome-spy/genome-spy/commit/6b551a3166c7e77c24de7c666c928343aa1e32e6)), closes [#183](https://github.com/genome-spy/genome-spy/issues/183)
* **playground:** improve layout on mobile devices ([f73ea49](https://github.com/genome-spy/genome-spy/commit/f73ea49bb7bfc50f48af01850fd3b8407d741585))
* **playground:** prevent word wrapping in toolbar ([7506731](https://github.com/genome-spy/genome-spy/commit/7506731e5bd58ec2bd7398e18e3e25ba219f41b2))

## [0.36.0](https://github.com/genome-spy/genome-spy/compare/v0.35.0...v0.36.0) (2023-08-18)

### Bug Fixes

* **core:** replace Axis with GenomeAxis in the schema ([e22d60e](https://github.com/genome-spy/genome-spy/commit/e22d60e770540d9db6ce5a9c0a937574f54ea4bd))

### Features

* **playground:** allow loading specs from urls ([2ae7118](https://github.com/genome-spy/genome-spy/commit/2ae7118fdfb4fd0f0936189252bf0ca204a23df9))
* **playground:** link the bowtie to the website ([e9d394b](https://github.com/genome-spy/genome-spy/commit/e9d394b612da56126cb31e6dc4c80c17f2ad6194))
* **playground:** show title/description in toolbar ([8d2f537](https://github.com/genome-spy/genome-spy/commit/8d2f5379cb087ffe4a8b35e4841353835a4a5351))

## [0.35.0](https://github.com/genome-spy/genome-spy/compare/v0.34.0...v0.35.0) (2023-08-16)

### Features

* `flatten` transform ([d22ea35](https://github.com/genome-spy/genome-spy/commit/d22ea35139c17566289b957bb45f95db5be92b2c))
* gff3 with tabix ([#177](https://github.com/genome-spy/genome-spy/issues/177)) ([6e69ce9](https://github.com/genome-spy/genome-spy/commit/6e69ce9646f4629de219d04b32339750af822597))

## [0.34.0](https://github.com/genome-spy/genome-spy/compare/v0.33.0...v0.34.0) (2023-06-16)

### Bug Fixes

* **app:** closeup view wasn't focused correctly when opened through context menu ([b37fb27](https://github.com/genome-spy/genome-spy/commit/b37fb27736953be380cdf5bc5824710033a1fe53))
* **app:** handle explicit child view width in `SampleView` ([fb580e5](https://github.com/genome-spy/genome-spy/commit/fb580e5a179f0794e8712f6b61181e4211e48ea0))
* **app:** problem with Redux state when samples are extracted from data ([d48e3ed](https://github.com/genome-spy/genome-spy/commit/d48e3ed405ed9945840a9c8d8e85ad06745b186a))
* **core:** handle interaction events also in UnitView ([b30af23](https://github.com/genome-spy/genome-spy/commit/b30af23a63347b841fa59fce00968ed7737183e8))
* **core:** propagate interaction events to all layers ([af7e900](https://github.com/genome-spy/genome-spy/commit/af7e900f9eb95e0e88c988e8309a1765fbc42dfe))

### Features

* **app:** allow sorting, filtering non-genomic data ([d7bb194](https://github.com/genome-spy/genome-spy/commit/d7bb194de3ce95c212ec6f19d4c975bb9374f5ea))

## [0.33.0](https://github.com/genome-spy/genome-spy/compare/v0.32.2...v0.33.0) (2023-06-07)

### Bug Fixes

* **app:** add a sensible error msg to `mergeFacets` ([c49b47f](https://github.com/genome-spy/genome-spy/commit/c49b47fb3db5099b7deaa29934593ce59d2f6d9a))
* **app:** extracting samples from data was broken ([8843ec5](https://github.com/genome-spy/genome-spy/commit/8843ec555f7a80ead9b5f972d1c3c36daf07ac7f))
* **app:** handling of paddings in `SampleView` ([b3b2eba](https://github.com/genome-spy/genome-spy/commit/b3b2eba0f02c4d9dc6cf49889e86125e672d8e18))
* **app:** hide axis grids from view visibility dropdown ([c219918](https://github.com/genome-spy/genome-spy/commit/c2199184e1ae8f20a715f213fd4655a43b9345cb))
* **app:** state problem in MergeFacets transform ([d58092c](https://github.com/genome-spy/genome-spy/commit/d58092c8695290ebd0142e3e64912aaf001dc5c9))
* **core:** `setViewport` misbehaved when clipRect was set but mark had no clip property set ([c4e7e08](https://github.com/genome-spy/genome-spy/commit/c4e7e08a6214103d595d1889c62ed6edd0f77139))
* **core:** viewport rounding error handling ([2e220da](https://github.com/genome-spy/genome-spy/commit/2e220da3ea066da31f6f4b4544bc6a622efccba5))

### Features

* **app:** support axes, grid lines, and view background in SampleView ([e68cf4b](https://github.com/genome-spy/genome-spy/commit/e68cf4be801948f0931274782c435e5a92b58d72))
* **core:** add `background` prop for canvas background color ([ffacfa5](https://github.com/genome-spy/genome-spy/commit/ffacfa5831c3722a24272853c0dc47fadb86a505))
* **core:** optimize `concat`'s default scale resolution for track-based layouts ([024c527](https://github.com/genome-spy/genome-spy/commit/024c527bb8ab23d3d59e87570901b930702b7077))
* **core:** shared axes in `concat` views ([#162](https://github.com/genome-spy/genome-spy/issues/162)) ([eaa660b](https://github.com/genome-spy/genome-spy/commit/eaa660b049ae5a17384d0095776ad8a510cd5c14))

### Performance Improvements

* **core:** don't set viewport if the size of the clipped coords is zero ([44dc9f0](https://github.com/genome-spy/genome-spy/commit/44dc9f0ed28d8bc7878032867122bb8cbaf38c30))

## [0.32.2](https://github.com/genome-spy/genome-spy/compare/v0.32.1...v0.32.2) (2023-05-24)

### Bug Fixes

* **core:** add missing zoom-transition to other continuous scales ([60dcf9c](https://github.com/genome-spy/genome-spy/commit/60dcf9cfda211b0b0579583fc2dc16d9c729bf71))
* **core:** axis ticks and grid lines were sometimes out of sync ([dd88840](https://github.com/genome-spy/genome-spy/commit/dd888403fa63a010143bea991e65a7fe2e32663a))
* **core:** update scale domains when data are loaded lazily ([b70376b](https://github.com/genome-spy/genome-spy/commit/b70376be5964f69afe296c0d72f27b6d098027b0))

## [0.32.1](https://github.com/genome-spy/genome-spy/compare/v0.32.0...v0.32.1) (2023-05-23)

### Bug Fixes

* **app:** hide children of invisible views in the menu ([f28129d](https://github.com/genome-spy/genome-spy/commit/f28129d789751d545927f3049995ceef2103986c))
* **core:** don't fetch lazy data for hidden views ([eaa0ce4](https://github.com/genome-spy/genome-spy/commit/eaa0ce46984784b143d5585a688770043a5e38f2))

## [0.32.0](https://github.com/genome-spy/genome-spy/compare/v0.31.2...v0.32.0) (2023-05-22)

### Features

* **core:** lazy loading for indexed FASTA, BigWig, and BigBed ([#153](https://github.com/genome-spy/genome-spy/issues/153)) ([aeb20f2](https://github.com/genome-spy/genome-spy/commit/aeb20f21e5db97a9b7fca81f7fc4663c85129c78))

## [0.31.2](https://github.com/genome-spy/genome-spy/compare/v0.31.1...v0.31.2) (2023-05-09)

**Note:** Version bump only for package root

## [0.31.1](https://github.com/genome-spy/genome-spy/compare/v0.31.0...v0.31.1) (2023-05-09)

**Note:** Version bump only for package root

## [0.31.0](https://github.com/genome-spy/genome-spy/compare/v0.30.3...v0.31.0) (2023-05-09)

### Features

* axis grids ([b9533ad](https://github.com/genome-spy/genome-spy/commit/b9533ad77e61e135bdab9247a0d8512bed9178cd)), closes [#58](https://github.com/genome-spy/genome-spy/issues/58)

## [0.30.3](https://github.com/tuner/genome-spy/compare/v0.30.2...v0.30.3) (2023-05-03)

### Bug Fixes

* **core:** prevent excessive CloneTransform optimization ([3ce08ff](https://github.com/tuner/genome-spy/commit/3ce08ff6e89869a1bf50327836ad1055c1799e98))

## [0.30.2](https://github.com/tuner/genome-spy/compare/v0.30.1...v0.30.2) (2023-04-28)

**Note:** Version bump only for package root

## [0.30.1](https://github.com/tuner/genome-spy/compare/v0.30.0...v0.30.1) (2023-04-28)

### Bug Fixes

* **core:** eliminate blurry edges in stretched sequence logo letters ([36365b3](https://github.com/tuner/genome-spy/commit/36365b31425179e774e07d7d196ec24cef466ed8))

## [0.30.0](https://github.com/tuner/genome-spy/compare/v0.29.0...v0.30.0) (2023-04-21)

### Bug Fixes

* **app:** search field was broken when sample faceting was not used ([ec31702](https://github.com/tuner/genome-spy/commit/ec31702ce3a55d7343ec7628563d44ed55ef5c31))
* **core:** don't snap zooming to marks with a constant value on x or y channel ([c43dcb4](https://github.com/tuner/genome-spy/commit/c43dcb4844acf983c515aa93c92256a767447e60))
* **core:** inconsistency between d3 and shader on threshold scale and interpolated scheme ([6d3d55e](https://github.com/tuner/genome-spy/commit/6d3d55e872aa63759544eb5f5ecddfc39ea42d09))
* **core:** incosistent color scheme when extracting domain from data ([ab523ad](https://github.com/tuner/genome-spy/commit/ab523ad9966be6daf917cd2da7d879429dbad8fc)), closes [#69](https://github.com/tuner/genome-spy/issues/69)
* **core:** piecewise color scale with more than three thresholds ([a033ef3](https://github.com/tuner/genome-spy/commit/a033ef3c98c9e14adf98cd9d0343cc2ffcb5f225))

### Features

* **app:** add advanced filter for sample names ([2fa3a1b](https://github.com/tuner/genome-spy/commit/2fa3a1b2af8f7e8e11984072e4e28c25208d99a9))

### Performance Improvements

* **app:** disable mergeFacets when the attached view is hidden ([c1eb057](https://github.com/tuner/genome-spy/commit/c1eb057dc0838a4e8b7e4ec1729b77918c7940de)), closes [#107](https://github.com/tuner/genome-spy/issues/107)
* **core:** use bitmask instead of modulo in `splitHighPrecision` ([0e502dd](https://github.com/tuner/genome-spy/commit/0e502ddccd8bd6973f4d198d65f8faf3c3a1c2da))

## [0.29.0](https://github.com/tuner/genome-spy/compare/v0.28.5...v0.29.0) (2023-03-24)

### Bug Fixes

* **app:** apply padding to SampleView when it's at root ([9f0f38c](https://github.com/tuner/genome-spy/commit/9f0f38c480399b32727f2e5e643f6b324c53cca9))
* **app:** render view background in sample facets ([2c78625](https://github.com/tuner/genome-spy/commit/2c7862593ba4ab27bbe991790c7972758f6c37ef))
* **core:** don't show tooltips for data objects with no properties ([01217cd](https://github.com/tuner/genome-spy/commit/01217cd5d9b7badad7bf3e4ec7b6be3524abfc52))
* **core:** repeat non-faceted data in facet views ([ad71cf2](https://github.com/tuner/genome-spy/commit/ad71cf2bb68a1b700eeddfc9a10306c27bdb9f09))

### Features

* **app:** make sample and attribute labels configurable ([8ac82db](https://github.com/tuner/genome-spy/commit/8ac82dba87b322a2d2688f9f53a065f193feabe9))

## [0.28.5](https://github.com/tuner/genome-spy/compare/v0.28.4...v0.28.5) (2023-03-16)

### Bug Fixes

* **app:** update the link in the help button ([6a25d4e](https://github.com/tuner/genome-spy/commit/6a25d4e5c361e6dd334dd2dd854037cb7b87e832))

## [0.28.4](https://github.com/tuner/genome-spy/compare/v0.28.3...v0.28.4) (2023-03-09)

**Note:** Version bump only for package root

## [0.28.3](https://github.com/tuner/genome-spy/compare/v0.28.2...v0.28.3) (2023-03-09)

**Note:** Version bump only for package root

## [0.28.2](https://github.com/tuner/genome-spy/compare/v0.28.1...v0.28.2) (2023-03-09)

### Performance Improvements

* **core:** re-enable caching of view size ([5f28392](https://github.com/tuner/genome-spy/commit/5f28392ea3938018098a6e041f80f208d1691f94))

## [0.28.1](https://github.com/tuner/genome-spy/compare/v0.28.0...v0.28.1) (2023-03-07)

### Bug Fixes

* **core:** fix a bug introduced in the previous commit ([f397ed5](https://github.com/tuner/genome-spy/commit/f397ed5fc22902b8b65966dcc49e45234eb21e66))

## [0.28.0](https://github.com/tuner/genome-spy/compare/v0.27.1...v0.28.0) (2023-03-07)

### Bug Fixes

* **core:** respect explicit GridView sizes ([2e4c6d9](https://github.com/tuner/genome-spy/commit/2e4c6d944cac3d6a2a039a4eb8941bbf8c289614)), closes [#117](https://github.com/tuner/genome-spy/issues/117)

### Features

* **app:** show filter-by-attribute examples in search help ([7c42c8e](https://github.com/tuner/genome-spy/commit/7c42c8e636b46e1bdbb649d674b944efeadea754)), closes [#126](https://github.com/tuner/genome-spy/issues/126)

## [0.27.1](https://github.com/tuner/genome-spy/compare/v0.27.0...v0.27.1) (2022-11-04)

### Bug Fixes

* **app:** an exact search match wasn't clickable in advanced filter dialog ([88d81e3](https://github.com/tuner/genome-spy/commit/88d81e33aed2271fcd2142268f4c3be05ab34e52))
* **app:** show GenomeSpy version in toolbar ([140b703](https://github.com/tuner/genome-spy/commit/140b703a208dc66d19ea875ba79e9718f144e3da))

## [0.27.0](https://github.com/tuner/genome-spy/compare/v0.26.1...v0.27.0) (2022-11-03)

### Features

* **app:** add "remove group" action ([#135](https://github.com/tuner/genome-spy/issues/135)) ([4f9269e](https://github.com/tuner/genome-spy/commit/4f9269e37f286059878bb2cd27a95d2536a42c30))
* **app:** add search field to categorical advanced filter ([6acfc89](https://github.com/tuner/genome-spy/commit/6acfc896051788c20c970e83e2ea9057648cb544)), closes [#136](https://github.com/tuner/genome-spy/issues/136)
* **app:** show group sizes in "group by thresholds" dialog ([14d4a69](https://github.com/tuner/genome-spy/commit/14d4a691da14bff5c13341c12ab9d2ab20da1a31))

## [0.26.1](https://github.com/tuner/genome-spy/compare/v0.26.0...v0.26.1) (2022-10-24)

### Bug Fixes

* **app:** histogram thresholds were broken after minification ([b67077f](https://github.com/tuner/genome-spy/commit/b67077f5152cd7c4aaa9a18e49482d548d744003))

## [0.26.0](https://github.com/tuner/genome-spy/compare/v0.25.1...v0.26.0) (2022-10-24)

### Features

* **app:** add histogram to advanced filtering and grouping ([#134](https://github.com/tuner/genome-spy/issues/134)) ([fb9ae38](https://github.com/tuner/genome-spy/commit/fb9ae38e38e9c6c11439f3f946ad745e88ab7389))

## [0.25.1](https://github.com/tuner/genome-spy/compare/v0.25.0...v0.25.1) (2022-10-13)

### Bug Fixes

* **core:** disastrous performance on Safari ([544cb80](https://github.com/tuner/genome-spy/commit/544cb80ece4c81e97ef08a86f2033291b74a8e4f))

## [0.25.0](https://github.com/tuner/genome-spy/compare/v0.24.2...v0.25.0) (2022-10-12)

### Features

* **app:** activate closeup (peeking) from context menu ([9591960](https://github.com/tuner/genome-spy/commit/9591960302643e1505bd804f2a75e8433d47c14b)), closes [#129](https://github.com/tuner/genome-spy/issues/129)
* **app:** round the left corners of group labels ([3efbc51](https://github.com/tuner/genome-spy/commit/3efbc518e90c4f55f33a504266f9667a1db3a7db))
* dynamic named data ([#132](https://github.com/tuner/genome-spy/issues/132)) ([b60f7f0](https://github.com/tuner/genome-spy/commit/b60f7f002944103e65f33844bdf66e3c6f2bf059))

## [0.24.2](https://github.com/tuner/genome-spy/compare/v0.24.1...v0.24.2) (2022-10-04)

### Bug Fixes

* **core:** link marks disappeared when zooming in ([299addb](https://github.com/tuner/genome-spy/commit/299addbc114f8bdde0900205569d224835d2e996)), closes [#124](https://github.com/tuner/genome-spy/issues/124)

## [0.24.1](https://github.com/tuner/genome-spy/compare/v0.24.0...v0.24.1) (2022-09-07)

**Note:** Version bump only for package root

## [0.24.0](https://github.com/tuner/genome-spy/compare/v0.23.0...v0.24.0) (2022-09-07)

### Bug Fixes

* **app:** order ordinal groups correctly ([344b761](https://github.com/tuner/genome-spy/commit/344b7616bcfb2822de831344e0a428accd74c8f2)), closes [#114](https://github.com/tuner/genome-spy/issues/114)
* **core:** point items disappeared when zooming close enough ([6969dd2](https://github.com/tuner/genome-spy/commit/6969dd2933d6247941ff75cb19292f89dc0bdacc))

### Features

* **app:** add "Retain first n categories of xxx" action ([4debaf7](https://github.com/tuner/genome-spy/commit/4debaf719b2fbc41fa74dbdb215645041fb2c477)), closes [#108](https://github.com/tuner/genome-spy/issues/108)
* **app:** add "retain group-wise matched samples" action ([1d1aeb4](https://github.com/tuner/genome-spy/commit/1d1aeb4b5dd12ac4ddc37f1c17499b116bb87b50)), closes [#113](https://github.com/tuner/genome-spy/issues/113)

## [0.23.0](https://github.com/tuner/genome-spy/compare/v0.22.1...v0.23.0) (2022-08-09)

### Bug Fixes

* **app:** improve link color in dialogs ([31d3aa8](https://github.com/tuner/genome-spy/commit/31d3aa8f941f3ea1a7914723facae1df160b2629))

### Features

* **app:** reset the state when bookmark tour ends ([8c1f00b](https://github.com/tuner/genome-spy/commit/8c1f00bafd34565cbc9af8b7120e0d9d3357b027))

## [0.22.1](https://github.com/tuner/genome-spy/compare/v0.22.0...v0.22.1) (2022-06-01)

### Performance Improvements

* **core:** semantic zoom on Apple Silicon GPU ([0a32f08](https://github.com/tuner/genome-spy/commit/0a32f081e531be21cbeef96b46ccffff5009a2a2))

## [0.22.0](https://github.com/tuner/genome-spy/compare/v0.21.0...v0.22.0) (2022-05-31)

### Bug Fixes

* **app:** keyboard shortcuts during a bookmark tour ([33bcfaa](https://github.com/tuner/genome-spy/commit/33bcfaa2bcda7e14bdf2327f4cbcd3ff5347a9e1))
* **app:** prevent warning when pressing esc in a dialog ([7b835ae](https://github.com/tuner/genome-spy/commit/7b835aee6118dc4c3f57d5c6be154e0f1c12c955))

### Features

* **app:** short urls to server-side bookmarks ([110a237](https://github.com/tuner/genome-spy/commit/110a2376d76527ad4d2d02d76a9b6fc8343fb822))
* **app:** use a unique view name to identify an attribute (really!) ([185c110](https://github.com/tuner/genome-spy/commit/185c110c04887516c5d2a7da7b00f2c6be4f3414))

## [0.21.0](https://github.com/tuner/genome-spy/compare/v0.20.0...v0.21.0) (2022-05-24)

### Features

* use a unique view name to identify an attribute ([6721b9e](https://github.com/tuner/genome-spy/commit/6721b9e8113974abb42491a390469f00d480e33e))

### Performance Improvements

* more uniform optimizations ([6039d12](https://github.com/tuner/genome-spy/commit/6039d125447637a5bc89c4a21c436076b55bc82a))
* optimize rect mark's uniforms ([2a6d587](https://github.com/tuner/genome-spy/commit/2a6d587df2328878fc0865dc15e35be78729158f))
* optimize rendering pipeline ([c587bf5](https://github.com/tuner/genome-spy/commit/c587bf5648884d9ea9eb94c92642a495c9f6c52e))
* optimize rendering pipeline, minor stuff ([8414998](https://github.com/tuner/genome-spy/commit/8414998882c1ae72ede0aadccc3f64181b717ad3))
* optimize rule mark's uniforms ([826138f](https://github.com/tuner/genome-spy/commit/826138fc4ff5bc8dc2aad50dd9d5e2e1e6fd6d31))
* replace x bisector with binned index ([7d05649](https://github.com/tuner/genome-spy/commit/7d0564940bf52f37e1294b7691dd7e01dcece9b4))
* use uniform block for viewport stuff ([5079214](https://github.com/tuner/genome-spy/commit/50792149368c66d745e4cd65ae9ccc394cb8c7b1))

## [0.20.0](https://github.com/tuner/genome-spy/compare/v0.19.1...v0.20.0) (2022-05-11)

### Bug Fixes

* **app:** adjust attributes' offset to make rects crispier ([e2e178d](https://github.com/tuner/genome-spy/commit/e2e178dca2f11f4969becc1b58396e43f2eb36c6))
* **app:** context menu didn't appear ([dadd57c](https://github.com/tuner/genome-spy/commit/dadd57c4f4059fe53ba51e69d3a9f447a104baa5))
* **app:** padding issue ([847bb8d](https://github.com/tuner/genome-spy/commit/847bb8def3a4b0800774571ee19946307a1554b1)), closes [#97](https://github.com/tuner/genome-spy/issues/97)

### Features

* **core:** view titles ([#101](https://github.com/tuner/genome-spy/issues/101)) ([b14bd85](https://github.com/tuner/genome-spy/commit/b14bd85aa487619cf3b42f1e364a803ef65a8921))

## [0.19.1](https://github.com/tuner/genome-spy/compare/v0.19.0...v0.19.1) (2022-04-11)

### Bug Fixes

* **core:** fix the previous commit (snapping) ([a0341b0](https://github.com/tuner/genome-spy/commit/a0341b0b5bade7d32531d15a11bce9c6f640e52a))
* **core:** snapping to point mark when zooming ([aaebdc2](https://github.com/tuner/genome-spy/commit/aaebdc261a9dbff9c3761835b08de2e0e30ffb52))
* gets rid of fp64 gpu hack that fails on m1 macs ([2aade84](https://github.com/tuner/genome-spy/commit/2aade84b2c8cdab45af3cf69fbfb644318c4a6b6)), closes [#92](https://github.com/tuner/genome-spy/issues/92)
* **playground:** import default spec properly. Fixes [#94](https://github.com/tuner/genome-spy/issues/94) ([0514a10](https://github.com/tuner/genome-spy/commit/0514a1045e1b06f990983ce51150ebd65c402325))

## [0.19.0](https://github.com/tuner/genome-spy/compare/v0.18.1...v0.19.0) (2022-03-28)

### Bug Fixes

* **core:** don't remove CloneTransform that comes after Collector ([e0246e2](https://github.com/tuner/genome-spy/commit/e0246e2bdf578982efe77b347c972909e0a2fd74))

### Features

* **app:** accept single chromosomes and single-base coords in the search field. Closes [#85](https://github.com/tuner/genome-spy/issues/85) ([eef5a44](https://github.com/tuner/genome-spy/commit/eef5a44334804bc5991dd5b74e4e22376a1915a2))
* **app:** advanced filter with "value at locus" ([eebb0e0](https://github.com/tuner/genome-spy/commit/eebb0e0953eedde22e3827ab76a42bab42fc0fb5))
* **app:** allow transforms in `aggregateSamples` ([8aed769](https://github.com/tuner/genome-spy/commit/8aed76923c840e69fc0798cdeb9acc56e983eef6))
* **app:** group samples by threshold on attribute ([dd9e5cf](https://github.com/tuner/genome-spy/commit/dd9e5cf5394d9733c50741369f226dec348be591))

## [0.18.1](https://github.com/tuner/genome-spy/compare/v0.18.0...v0.18.1) (2022-02-10)

**Note:** Version bump only for package root

## [0.18.0](https://github.com/tuner/genome-spy/compare/v0.17.1...v0.18.0) (2022-02-10)

### Bug Fixes

* **app:** hide fullscreen button on unsupported browsers ([e2f2c2a](https://github.com/tuner/genome-spy/commit/e2f2c2a0ed81b3b9d5eb9df77b78b0b82b15b2d6))
* **app:** make font and icon sizes consistent across browsers ([fb1f3d1](https://github.com/tuner/genome-spy/commit/fb1f3d1ec23b290ce8a00d394e0aeb9583f954f4))
* **app:** make spacing of buttons consistent in modal dialogs ([b780c0a](https://github.com/tuner/genome-spy/commit/b780c0ae7a991f46506399d7c53e9f6af6722682))
* **app:** relative URLs in bookmark notes now use spec's path as baseUrl ([4ccb433](https://github.com/tuner/genome-spy/commit/4ccb433d3663d189fa2bc29a1b7ee28e63925597))

### Features

* **playground:** validate spec using JSON schema ([#87](https://github.com/tuner/genome-spy/issues/87)) ([d6fc84c](https://github.com/tuner/genome-spy/commit/d6fc84c7c090931c96b8e571701249090a03f49e))

## [0.17.1](https://github.com/tuner/genome-spy/compare/v0.17.0...v0.17.1) (2022-01-21)

### Bug Fixes

* **app:** bad usability of "Share bookmark" dialog ([325994c](https://github.com/tuner/genome-spy/commit/325994c05ade17f479b677403078d748ff8a1a12))

## [0.17.0](https://github.com/tuner/genome-spy/compare/v0.16.0...v0.17.0) (2022-01-21)

### Bug Fixes

* **app:** don't suppress tooltips when using a "tour" modal ([7533e27](https://github.com/tuner/genome-spy/commit/7533e27a1b71baaaace21263057552020fa6ced4))
* **app:** open links in markdown in new tab ([46c0f83](https://github.com/tuner/genome-spy/commit/46c0f833fc785bd8aebbf7ea9f40cef7e0e77403))

### Features

* **app:** multilevel context menu ([#70](https://github.com/tuner/genome-spy/issues/70)) ([b2212ac](https://github.com/tuner/genome-spy/commit/b2212ac450fa751387aaad37532f9ec3f3564be4))
* **app:** remote bookmarks and bookmark tour ([#71](https://github.com/tuner/genome-spy/issues/71)) ([54211aa](https://github.com/tuner/genome-spy/commit/54211aa09aecf0dda1205b20df1d00cc87c8254f))

## [0.16.0](https://github.com/tuner/genome-spy/compare/v0.15.0...v0.16.0) (2021-12-20)

### Bug Fixes

* paddingInner of glsl band scale when there's only a single band ([31005e1](https://github.com/tuner/genome-spy/commit/31005e18c95633f5587d5fff55df83acd6142c51))

### Features

* support categorical datums ([fc25855](https://github.com/tuner/genome-spy/commit/fc25855af07886cb31efce86f1c3a30d0e12fa94)), closes [#54](https://github.com/tuner/genome-spy/issues/54)

## [0.15.0](https://github.com/tuner/genome-spy/compare/v0.14.2...v0.15.0) (2021-11-25)

### Bug Fixes

* **playground:** put genomespy into a scrollable viewport ([e43ea76](https://github.com/tuner/genome-spy/commit/e43ea76e1cb2f1cf11b9cd0e977ce05ffd4ae217))

### Features

* **playground:** add version number to toolbar ([e79551d](https://github.com/tuner/genome-spy/commit/e79551d1111e250dc94db4678a0822615d7864bb))
* **playground:** replace CodeMirror 5 with Monaco ([#64](https://github.com/tuner/genome-spy/issues/64)) ([2f20957](https://github.com/tuner/genome-spy/commit/2f20957139385914091bd11ebc95510f80a3fad4))

## [0.14.2](https://github.com/tuner/genome-spy/compare/v0.14.1...v0.14.2) (2021-11-24)

### Bug Fixes

* **playground:** indent selection with tab ([a01c2a8](https://github.com/tuner/genome-spy/commit/a01c2a85dcad66ea7c069b084d792870d9d682e9))

## [0.14.1](https://github.com/tuner/genome-spy/compare/v0.14.0...v0.14.1) (2021-11-23)

### Bug Fixes

* a dummy change. testing versioning/publishing ([efba81f](https://github.com/tuner/genome-spy/commit/efba81f769f38a8a11d1c68078d64d249c5e7c46))

## [0.14.0](https://github.com/tuner/genome-spy/compare/v0.13.0...v0.14.0) (2021-11-23)

### Features

* split GenomeSpy "core" and "app" into separate, scoped npm packages ([#62](https://github.com/tuner/genome-spy/issues/62)) ([f3efe78](https://github.com/tuner/genome-spy/commit/f3efe783961a416d8b12b96d563a963b87829dfa))

## [0.13.0](https://github.com/tuner/genome-spy/compare/v0.12.1...v0.13.0) (2021-11-22)

### Bug Fixes

* disable "Restore defaults" in view visibility menu when in default state ([41c059b](https://github.com/tuner/genome-spy/commit/41c059b848fa8ccfe9241455061178a2596beff5))
* incorrect form validation in quantitative filtering dialog ([4a75ecd](https://github.com/tuner/genome-spy/commit/4a75ecda52cd3f395a6918059bcf76290eb3a49f))
* suppress tooltip when a dropdown menu is open ([a84bcf5](https://github.com/tuner/genome-spy/commit/a84bcf5d7158875140da30043f127a99c1585e44))

### Features

* advanced filtering dialog for sample metadata and other attributes ([#61](https://github.com/tuner/genome-spy/issues/61)) ([3cc0b25](https://github.com/tuner/genome-spy/commit/3cc0b25a607726d1193a05d53ad6b663ccdd753f))

## [0.12.1](https://github.com/tuner/genome-spy/compare/v0.12.0...v0.12.1) (2021-11-18)

### Bug Fixes

* left/right alignment of rotated, ranged text ([#59](https://github.com/tuner/genome-spy/issues/59)) ([0c6104d](https://github.com/tuner/genome-spy/commit/0c6104d133609792ce02e9a545844fca7697d574))
* vertical (orient: left/right) genome axis was rendered incorrectly ([#60](https://github.com/tuner/genome-spy/issues/60)) ([03e5383](https://github.com/tuner/genome-spy/commit/03e5383f4b117c6ef66bb40daac53da3ccafc410))

## [0.12.0](https://github.com/tuner/genome-spy/compare/v0.11.0...v0.12.0) (2021-11-16)

### Bug Fixes

* attribute context menu ([4a09a73](https://github.com/tuner/genome-spy/commit/4a09a737fbd880ccceef338f6fca724c4d889503))
* properly access `storeHelper` in mergeFacets transform ([04e57e6](https://github.com/tuner/genome-spy/commit/04e57e65d9309a80fb1eb97a9833a74d33f6c0cd))
* track undo states only for slices registered to provenance ([01ab1aa](https://github.com/tuner/genome-spy/commit/01ab1aab634de894abf9aba8568a7b9cadf793bb))

### Features

* configurable view visibilities ([#57](https://github.com/tuner/genome-spy/issues/57)) ([c99a828](https://github.com/tuner/genome-spy/commit/c99a828764403bb15cd43595bd70e74b48370742))

## [0.11.0](https://github.com/tuner/genome-spy/compare/v0.10.0...v0.11.0) (2021-11-08)

### Features

* bookmark sharing ([723de00](https://github.com/tuner/genome-spy/commit/723de00477ae4169f32ac8157ed4d602f29b414d))

## [0.10.0](https://github.com/tuner/genome-spy/compare/v0.9.0...v0.10.0) (2021-11-02)

### Bug Fixes

* adjust line-height of operator symbols in context menus etc ([791cdfe](https://github.com/tuner/genome-spy/commit/791cdfe61bae5a2bdd1f9816df708c4067babb74))
* don't complain about missing renderingContext (if it's not yet available) ([d8715f6](https://github.com/tuner/genome-spy/commit/d8715f6ed63947b7ff560b8f64aa671b3e1cf2d0))
* filter Redux' internal actions from provenance dropdown ([f10b2a3](https://github.com/tuner/genome-spy/commit/f10b2a30257592e73502f3321d640a8d5165e4d6))
* filter Redux' internal actions from undo history ([6bb31ea](https://github.com/tuner/genome-spy/commit/6bb31ea5a9e6803ccf9d804a6275baf0adc754ea))
* uncaught error in attribute highlighting ([56a2190](https://github.com/tuner/genome-spy/commit/56a21900504a880d29973b56dcfc27952df85565))
* uncaught error in listener that closes search dropdown ([c944589](https://github.com/tuner/genome-spy/commit/c944589bcfc7d65803ed3cd7dd60540eb3c4da3c))
* update state when the url hash is changed ([fc62ad2](https://github.com/tuner/genome-spy/commit/fc62ad2bfb674ee3b06300435c283860af97a74f))
* use less/greater than unicode symbols in context menus ([fb3c892](https://github.com/tuner/genome-spy/commit/fb3c89265d2b98c3744251b6f5aed1674aec2812))
* various errors when SampleSlice is not present ([193b941](https://github.com/tuner/genome-spy/commit/193b941b6f7028958bf5d755b6a5ad148f2729d2))

### Features

* add crc32 checksum to the state hash in url ([f6c4284](https://github.com/tuner/genome-spy/commit/f6c4284cc595d73e0e58b06822fdc2cb75d94538))
* filtering/sorting by sample id ([f364400](https://github.com/tuner/genome-spy/commit/f36440030fb7afd44a6b2c5b793b6de00dc05480))

## [0.9.0](https://github.com/tuner/genome-spy/compare/v0.8.0...v0.9.0) (2021-10-21)

### Features

* improved bookmarking ([#46](https://github.com/tuner/genome-spy/issues/46)) ([0f2c8ec](https://github.com/tuner/genome-spy/commit/0f2c8ece6927e7ca50dd2c224adc7b97cd27bb55))

## [0.8.0](https://github.com/tuner/genome-spy/compare/v0.7.0...v0.8.0) (2021-10-20)

### Bug Fixes

* endpoint rounding in conversion from continuous to chromosomal intervals ([1576328](https://github.com/tuner/genome-spy/commit/15763285604cb3db07367cfa4f98ab6dec2c7c66))
* return a proper "complex" domain when it comprises the whole genome ([20b832f](https://github.com/tuner/genome-spy/commit/20b832ff607d5e8afae297b890c7945bd7c61e4e))

### Features

* store all (named) scale domains in bookmarks ([ded9141](https://github.com/tuner/genome-spy/commit/ded9141c9c50fadab154c7e383ebd696851c52e6))
* update zoomed scale domains to url hash ([96da343](https://github.com/tuner/genome-spy/commit/96da3437773a19aab09ebff722cc10e16c30f3d4))

## [0.7.0](https://github.com/tuner/genome-spy/compare/v0.6.0...v0.7.0) (2021-10-14)

### Bug Fixes

* group label positions when window is resized ([ca72dd0](https://github.com/tuner/genome-spy/commit/ca72dd0c6bb61232467f36be203bda57095b7c45))
* provide an event object for clicks that didn't hit a mark ([19022f1](https://github.com/tuner/genome-spy/commit/19022f1379b8e42d97b4e6051f04c6726b40778f))

### Features

* add removeEventListener to the api ([04f29e3](https://github.com/tuner/genome-spy/commit/04f29e3242b0a4ef80a3e50696141d888d78c75a))
* add sagittaScaleFactor prop to link mark ([758585f](https://github.com/tuner/genome-spy/commit/758585f474c93fef81abfef687a32ea677b80a37))
* named and observable scales ([#45](https://github.com/tuner/genome-spy/issues/45)) ([4011548](https://github.com/tuner/genome-spy/commit/4011548ff43c9562d434328172cdb335909e43a2))

## [0.6.0](https://github.com/tuner/genome-spy/compare/v0.5.3...v0.6.0) (2021-09-28)

### Bug Fixes

* implicit provenance undo when the current node is not the last one ([0146fab](https://github.com/tuner/genome-spy/commit/0146fab72459def5b4c99682a35c95746ee44f88))
* improve search field's focus/selection behavior ([fd68e5d](https://github.com/tuner/genome-spy/commit/fd68e5dffa13139ad614e595a585c299fc34b165))

### Features

* implicit provenance undo when using the search field to filter samples by nominal attributes ([4c195c6](https://github.com/tuner/genome-spy/commit/4c195c6264fe84da15aa47d763471135cae37d54))

## [0.5.3](https://github.com/tuner/genome-spy/compare/v0.5.2...v0.5.3) (2021-09-26)

### Bug Fixes

* hide secondary channels in axis titles when primary has an explicit title ([7d30100](https://github.com/tuner/genome-spy/commit/7d30100c2aa711facf69737156469a300b1c846d))
* padding property of index and locus scales ([b854ad7](https://github.com/tuner/genome-spy/commit/b854ad7c7f127e0c3eb65c7e7e440fd1eff1feae))
* rule mark with undefined x/y encoding ([a6bd807](https://github.com/tuner/genome-spy/commit/a6bd8070825116983c62ade259e2cb1a9088a822))

## [0.5.2](https://github.com/tuner/genome-spy/compare/v0.5.1...v0.5.2) (2021-09-20)

### Bug Fixes

* colors in tooltip ([1bf1a0e](https://github.com/tuner/genome-spy/commit/1bf1a0ea3fb4b415e454c681d42b59ac00e25fbf))

## [0.5.1](https://github.com/tuner/genome-spy/compare/v0.5.0...v0.5.1) (2021-09-18)

### Bug Fixes

* sampleAttributePanel hovering ([3567cdf](https://github.com/tuner/genome-spy/commit/3567cdf8788214006b9cf5cb44e499744d9d02b3))

## [0.5.0](https://github.com/tuner/genome-spy/compare/v0.4.0...v0.5.0) (2021-09-17)

### Bug Fixes

* baseUrl handling when importing views ([609d432](https://github.com/tuner/genome-spy/commit/609d43246cc475cf727e7c61ff9f42f41ce62e3e))
* handle scale resolution of color/stroke/fill correcly ([6cbd685](https://github.com/tuner/genome-spy/commit/6cbd685b25f756322d43ec0e927f052782eb91d6))
* point mark's angle direction ([c3b6d5b](https://github.com/tuner/genome-spy/commit/c3b6d5b58abe97bc26445584c4f606136d6a4606))
* text mark's squeeze property ([a8cb939](https://github.com/tuner/genome-spy/commit/a8cb9393a16da586ac85d09aafc9d8bd8385d102))

### Features

* add offset prop to linearizeGenomicCoord ([cc7d070](https://github.com/tuner/genome-spy/commit/cc7d0701670e4458bb8fb75f533c2a048d28eb45))
* promote text mark's angle prop to channel ([5e4c8e4](https://github.com/tuner/genome-spy/commit/5e4c8e44e1734fcd82f73d3e5462cfa0d79a1010))
* properly stroked point marks + angle channel ([#44](https://github.com/tuner/genome-spy/issues/44)) ([81ef701](https://github.com/tuner/genome-spy/commit/81ef701dc35b37b611626bf3f3e89220016bbb26))
* stroked and rounded rects ([#42](https://github.com/tuner/genome-spy/issues/42)) ([a517f70](https://github.com/tuner/genome-spy/commit/a517f7009dc9c3c26b665c65736b6682df592f07))
* view backgrounds ([#43](https://github.com/tuner/genome-spy/issues/43)) ([810caf2](https://github.com/tuner/genome-spy/commit/810caf25db8214ec482ad2ac65360b375cc2b397))

## [0.4.0](https://github.com/tuner/genome-spy/compare/v0.3.0...v0.4.0) (2021-08-26)

### Bug Fixes

* import topk -> topK. Compilation failed on linux ([f35fe0e](https://github.com/tuner/genome-spy/commit/f35fe0ed199d5ce3b4c09c340fc7f04c9c8e12aa))
* improve sample attribute highlight behavior ([76479ce](https://github.com/tuner/genome-spy/commit/76479ce5c92da93c2794fb223dd485d2f458bf25))

### Features

* abortable transition ([ddd39ee](https://github.com/tuner/genome-spy/commit/ddd39eeb240737cd5611bdefaeaf052ecb72f6ca))
* highlight sample attribute column upon hover ([ceb5d61](https://github.com/tuner/genome-spy/commit/ceb5d61be3f0f173c80b0a96c5ac626207ebc73e))
* transition delay ([9f4a535](https://github.com/tuner/genome-spy/commit/9f4a535356a0cf82a255b92a3b0a89affe4a8266))

## [0.3.0](https://github.com/tuner/genome-spy/compare/v0.2.0...v0.3.0) (2021-08-20)

### Features

- accept strings and HTMLElements from tooltip handlers ([f5eef50](https://github.com/tuner/genome-spy/commit/f5eef5020bee8758373d5a2f9247e105f513bcb0))
- export lit's html tag function ([d0d993c](https://github.com/tuner/genome-spy/commit/d0d993c0def00e0077c62071a21c54fb265f2ae0))

## [0.2.0](https://github.com/tuner/genome-spy/compare/v0.1.7...v0.2.0) (2021-08-20)

### Bug Fixes

- make FlexDimensions immutable ([b94a665](https://github.com/tuner/genome-spy/commit/b94a66517fbc9862235e4160192de012c08c1975))
- problem with groupPanel and no initial groups ([9552ed7](https://github.com/tuner/genome-spy/commit/9552ed70db74fbf1a879063e7c3a7268b92053fd))
- reckon outerPadding with step-based sizes ([bfd0210](https://github.com/tuner/genome-spy/commit/bfd0210568942a2b2da4317312b62e0873bb671b))
- squeeze and flush rotated text ([3ce96d5](https://github.com/tuner/genome-spy/commit/3ce96d55ea3dd36562139dbc24bfe4fe964f352b))
- typings of view paddings ([52055e0](https://github.com/tuner/genome-spy/commit/52055e0061c421882ab47ef3d1d986ce08924119))

### Features

- "excluded" scale/axis resolution ([f98d5d9](https://github.com/tuner/genome-spy/commit/f98d5d9cb0aa79ecd934e80f0f5756c3d36afc80))
- configurable default scale/axis resolution ([fde95ce](https://github.com/tuner/genome-spy/commit/fde95cee27158bd2cb8cc39b56582f3eb1574e95))
- custom tooltip handlers ([#38](https://github.com/tuner/genome-spy/issues/38)) ([2690eeb](https://github.com/tuner/genome-spy/commit/2690eeb4d62ad3842e7ef131a40747e89cf1e667))
- group labels in sample view ([#37](https://github.com/tuner/genome-spy/issues/37)) ([c57eecb](https://github.com/tuner/genome-spy/commit/c57eecb137f5943a2c7f1538afd51afb24e94ed7))
- step-based sizes ([8a2e91d](https://github.com/tuner/genome-spy/commit/8a2e91d0acb091442e6efd42aa44e51bf00856a8))
- zoom extent and genomic coordinate domains ([#30](https://github.com/tuner/genome-spy/issues/30)) ([28d61c4](https://github.com/tuner/genome-spy/commit/28d61c4794009a17c631e1d4ff9007b6b2740d26))

### Performance Improvements

- optimize range texture updating ([f16a717](https://github.com/tuner/genome-spy/commit/f16a717b9fbb81e04c59b80898634f2033220576))
