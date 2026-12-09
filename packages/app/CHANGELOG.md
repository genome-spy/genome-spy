# Change Log

## 1.4.0

### Minor Changes

- Control view visibility with parameter expressions and the embedding API.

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

- Limit the width of long sample labels in the sidebar with an ellipsis or a
  fade at the column edge. Tooltips and menus show the full sample names.
  ([#765](https://github.com/genome-spy/genome-spy/pull/765))
  [@tuner](https://github.com/tuner)

### Patch Changes

- Prevent the metadata column picker from adding a suggestion for an earlier
  query when you type and press Enter quickly.
  ([`841df65`](https://github.com/genome-spy/genome-spy/commit/841df65aa017196c772868addd331d8edbac4cdf))
  [@tuner](https://github.com/tuner)

- Make App dialogs close reliably with animations disabled, announce their
  titles to screen readers, and use a short fade for users who prefer reduced
  motion.
  ([`89b0eee`](https://github.com/genome-spy/genome-spy/commit/89b0eee7275c473edcd03f0e278734b4bdf87c50))
  [@tuner](https://github.com/tuner)

- Speed up restoring bookmarks that rebuild sample metadata columns.
  ([#801](https://github.com/genome-spy/genome-spy/pull/801))
  [@tuner](https://github.com/tuner)

- Keep sample labels below sticky summaries when scrolling in close-up view.
  ([`d9c18e8`](https://github.com/genome-spy/genome-spy/commit/d9c18e8fac2df9b2ee2db925882b388719699ac1))
  [@tuner](https://github.com/tuner)

- GenomeSpy Core and App now use a columnar dataflow engine. The change spans
  data loading, transforms, and rendering. Arrow IPC, Parquet, CSV, and TSV
  sources can supply columns directly. Transforms can share those buffers, and
  renderers can read columns when preparing marks. This reduces allocations and
  speeds up interactions such as regrouping samples and loading new windows in
  large genomic tracks. Dense BAM views also use less memory.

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

- Load the experimental Agent API statically to fix a build warning and avoid a
  larger compressed startup payload in the standalone browser build. Import
  `createAgentApi` from `@genome-spy/app/agentApi`.
  ([`b8eb124`](https://github.com/genome-spy/genome-spy/commit/b8eb124ef3b9044423da6695b199ef8e0f190f3c))
  [@tuner](https://github.com/tuner)

- Speed up deriving sample metadata from genomic intervals and discovering
  feature values for filters by reading matching features first.
  ([#796](https://github.com/genome-spy/genome-spy/pull/796))
  [@tuner](https://github.com/tuner)

- Restore the group column and its labels when samples are grouped
  interactively.
  ([`9924e14`](https://github.com/genome-spy/genome-spy/commit/9924e1471de4f1b10767cd9123f32c726aaf495f))
  [@tuner](https://github.com/tuner)

- Keep metadata rows aligned with samples when an attribute is named `sample` or
  `_sampleId`. Hide sample marks when summaries and group gaps consume the
  available height. ([#660](https://github.com/genome-spy/genome-spy/pull/660))
  [@tuner](https://github.com/tuner)

- Infer sample IDs from the main data tracks even when their scales are
  independent. ([#793](https://github.com/genome-spy/genome-spy/pull/793))
  [@tuner](https://github.com/tuner)

- Reduce download sizes for the Core and App JSON Schemas.
  ([#744](https://github.com/genome-spy/genome-spy/pull/744))
  [@tuner](https://github.com/tuner)

- Reduce Core and App JSON Schema downloads by sharing repeated definitions.
  ([#745](https://github.com/genome-spy/genome-spy/pull/745))
  [@tuner](https://github.com/tuner)

- Save PNG and SVG in Playground with the same export dialogs as GenomeSpy App.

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

- Updated dependencies
  [[`15aae2c`](https://github.com/genome-spy/genome-spy/commit/15aae2ca2e7e84b789681b696e73b06ca16667e2),
  [`d40440d`](https://github.com/genome-spy/genome-spy/commit/d40440dde801cb88e29bf0aa62d2c99fac4c93b0),
  [`2e1273e`](https://github.com/genome-spy/genome-spy/commit/2e1273e794625a33139a98dcd4d57d793af91690),
  [`447df59`](https://github.com/genome-spy/genome-spy/commit/447df59cb448394cd8f66e5ad3ea6c933cc7bc0b),
  [`d688411`](https://github.com/genome-spy/genome-spy/commit/d6884111992f913c4c88f395b2907d939d9c7db0),
  [`0e1d13c`](https://github.com/genome-spy/genome-spy/commit/0e1d13ca3ac511edd45e9e0719e0842e3a0314e5),
  [`9a1a09f`](https://github.com/genome-spy/genome-spy/commit/9a1a09f33f6c8dfe7cfcd877a7658fe4baf4ec81),
  [`56f8cef`](https://github.com/genome-spy/genome-spy/commit/56f8cef080482ad272e4937fe9f43c4e34f42656),
  [`af6e7d2`](https://github.com/genome-spy/genome-spy/commit/af6e7d27226d9372583836cba83a68792eb95010),
  [`a7ff03a`](https://github.com/genome-spy/genome-spy/commit/a7ff03af48859d2be5326e79df92a6ab5ee25448),
  [`083b5d5`](https://github.com/genome-spy/genome-spy/commit/083b5d5b3750b116d2bd3561a640f7e4c6f293d7),
  [`67a6c66`](https://github.com/genome-spy/genome-spy/commit/67a6c6672bd6d47069c19bc6447b836586006b60),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`7333f13`](https://github.com/genome-spy/genome-spy/commit/7333f13a7018ec5589ca1405aea0c5859623f629),
  [`04bbc07`](https://github.com/genome-spy/genome-spy/commit/04bbc07051dca2c96bfcad11c2bf3d1ec2f88dc4),
  [`edf6104`](https://github.com/genome-spy/genome-spy/commit/edf61040901fecfd62a39e5dfcd37a6e8a729402),
  [`6c5f43b`](https://github.com/genome-spy/genome-spy/commit/6c5f43b97d7565fb6cf9c27a9d21e85e55c5b213),
  [`ebdbef8`](https://github.com/genome-spy/genome-spy/commit/ebdbef8c692ef303b6af59d718648c84ffaafa1d),
  [`bbc4b72`](https://github.com/genome-spy/genome-spy/commit/bbc4b7226c77ad4cb293b97d5501a88dadd89173),
  [`d907cc8`](https://github.com/genome-spy/genome-spy/commit/d907cc812d9d432aa61a2ed1527d069ede51bc85),
  [`f71d29a`](https://github.com/genome-spy/genome-spy/commit/f71d29a3b751ec2b8247b1bdb43d0eafba572e13),
  [`2d8a33d`](https://github.com/genome-spy/genome-spy/commit/2d8a33d9b103952b1892aea8c344c76a296114b8),
  [`ad6ce5d`](https://github.com/genome-spy/genome-spy/commit/ad6ce5d037b8573305095e575675c9847befd32d),
  [`11a2428`](https://github.com/genome-spy/genome-spy/commit/11a24288e7feb730194cf8c40aea42b8ba2bb526),
  [`ae200bd`](https://github.com/genome-spy/genome-spy/commit/ae200bd65ef4b5f9da78100378fd616260b24165),
  [`561d054`](https://github.com/genome-spy/genome-spy/commit/561d05469cd0039d5145b3d92a47df6be523a306),
  [`a0447eb`](https://github.com/genome-spy/genome-spy/commit/a0447eb20f82e5f705b18b0b79eae95faaa7bbcb),
  [`ad6ce5d`](https://github.com/genome-spy/genome-spy/commit/ad6ce5d037b8573305095e575675c9847befd32d),
  [`30de31c`](https://github.com/genome-spy/genome-spy/commit/30de31cf2e97a7e022b39efcfe292c10da39cdd2),
  [`596f5e3`](https://github.com/genome-spy/genome-spy/commit/596f5e3dc0a9bff8f66dd7cb3f9bb620f9f7a00d),
  [`9b5fe9f`](https://github.com/genome-spy/genome-spy/commit/9b5fe9fd797dd8e0c907a4f48cec8f117003fbca),
  [`9ba805a`](https://github.com/genome-spy/genome-spy/commit/9ba805a39788abbd1ca4acf9454ff1efe48a524e),
  [`bccf4c4`](https://github.com/genome-spy/genome-spy/commit/bccf4c48b62acfe3389a2c0b0d307da9725b3b6d),
  [`13069e4`](https://github.com/genome-spy/genome-spy/commit/13069e4090703da682dae8d1e04400800db7ce03),
  [`b20330b`](https://github.com/genome-spy/genome-spy/commit/b20330b8916807c195b1cbbf42486b496a3bc652),
  [`d96581a`](https://github.com/genome-spy/genome-spy/commit/d96581ad70d1aca423534f1e0ca0a0a115b4708c),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`b36f664`](https://github.com/genome-spy/genome-spy/commit/b36f664d8b9e2f51a7dd225c22d7a164ec321450),
  [`be49ec8`](https://github.com/genome-spy/genome-spy/commit/be49ec8dec69582196929b3d38f09c25bf3313ed),
  [`7421666`](https://github.com/genome-spy/genome-spy/commit/74216666858945d3cdbfef6cd84e4069d4bcdad6),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`38eb249`](https://github.com/genome-spy/genome-spy/commit/38eb2492e178a1e318ad99b2af2fc5667fb884b2),
  [`dca3fa0`](https://github.com/genome-spy/genome-spy/commit/dca3fa084bac106324e2af2c8674ee15dbdb880a),
  [`03729f4`](https://github.com/genome-spy/genome-spy/commit/03729f4be36021aaed6009d58ee5b440490421bc),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`d09ac84`](https://github.com/genome-spy/genome-spy/commit/d09ac84af30dd7e9eac386621325dffe589c97b6),
  [`c904ff8`](https://github.com/genome-spy/genome-spy/commit/c904ff898f89398302bf5a49bcf6da7af1e8cf78),
  [`b06f14f`](https://github.com/genome-spy/genome-spy/commit/b06f14fd03fda39de59ad70407c0b18005318293),
  [`fe70b8f`](https://github.com/genome-spy/genome-spy/commit/fe70b8ff4b23af5438bcefaa8bb5cb702b01dc58),
  [`9702120`](https://github.com/genome-spy/genome-spy/commit/97021202dc9267e36fe3ecbaeedc988ad2e0e325),
  [`6250316`](https://github.com/genome-spy/genome-spy/commit/625031624912add85ba7bde23552fcf4def2335e),
  [`c226202`](https://github.com/genome-spy/genome-spy/commit/c226202993761325553e8a792ac2a0038ac2b9a4),
  [`fbee9a6`](https://github.com/genome-spy/genome-spy/commit/fbee9a651cf9f90e0cf8135e7618736e821e3c3c),
  [`e64a179`](https://github.com/genome-spy/genome-spy/commit/e64a179a2a4c513a5641cabcd267252b8b208a58),
  [`5a2b42d`](https://github.com/genome-spy/genome-spy/commit/5a2b42d33fd007c918a98d7e486b777b9d421a1b),
  [`711ae4b`](https://github.com/genome-spy/genome-spy/commit/711ae4beae9fbc83814c1576d20090286f7871e4),
  [`196fa88`](https://github.com/genome-spy/genome-spy/commit/196fa88380cdba21be6a7208d663ffa2a866e7c6),
  [`dcf6706`](https://github.com/genome-spy/genome-spy/commit/dcf67069172cb3e74a8373bc01d27c60692cec5d),
  [`f71d29a`](https://github.com/genome-spy/genome-spy/commit/f71d29a3b751ec2b8247b1bdb43d0eafba572e13),
  [`3563b81`](https://github.com/genome-spy/genome-spy/commit/3563b8164727f56edb46d579f880bb6f3ead5875),
  [`6b5d763`](https://github.com/genome-spy/genome-spy/commit/6b5d763803489d1ede093a6b05bdc4b08cdad149),
  [`e5252a4`](https://github.com/genome-spy/genome-spy/commit/e5252a4189f05018d9fbe67951e9ed38cfc542de),
  [`5762ebf`](https://github.com/genome-spy/genome-spy/commit/5762ebf19872013f57dfeaa33c5b198aa4f20c0d),
  [`01148c0`](https://github.com/genome-spy/genome-spy/commit/01148c022f7d3bf2ece0c93dfd5895ece839cf0a),
  [`7f35675`](https://github.com/genome-spy/genome-spy/commit/7f356755f578e7fee41bb70613f7841a9be9d172),
  [`fbee9a6`](https://github.com/genome-spy/genome-spy/commit/fbee9a651cf9f90e0cf8135e7618736e821e3c3c),
  [`bfbd941`](https://github.com/genome-spy/genome-spy/commit/bfbd94171ae1f1e3f57ed771ee821a098db684a2),
  [`6072882`](https://github.com/genome-spy/genome-spy/commit/60728821bfe301500b8176d32240eb09c4d93eac),
  [`5278fb7`](https://github.com/genome-spy/genome-spy/commit/5278fb70d166b4e76f98e27b6c0a15593d565365),
  [`0f85fde`](https://github.com/genome-spy/genome-spy/commit/0f85fde611c1a6d0d1157c70f95a6bcc12dfe3f0),
  [`6bbd52c`](https://github.com/genome-spy/genome-spy/commit/6bbd52c2e515a560b2913798cd020157613ada42),
  [`5131ebb`](https://github.com/genome-spy/genome-spy/commit/5131ebb7cee4ad4695f89d96319aa25d3b06948f),
  [`2457330`](https://github.com/genome-spy/genome-spy/commit/2457330ae69320676128788548d0f2b9a4beea03),
  [`7aeeb32`](https://github.com/genome-spy/genome-spy/commit/7aeeb320047661b1792152dd352d4d6ce1557107),
  [`04bbc07`](https://github.com/genome-spy/genome-spy/commit/04bbc07051dca2c96bfcad11c2bf3d1ec2f88dc4),
  [`b23683c`](https://github.com/genome-spy/genome-spy/commit/b23683c915502dde77ddbf738039bb7811ebcf1b),
  [`78c901b`](https://github.com/genome-spy/genome-spy/commit/78c901b4e20928acdef0b0dea1069686f7c1340e),
  [`5005cee`](https://github.com/genome-spy/genome-spy/commit/5005ceea93a13821a0448c34bcc7699bd62f1ea5),
  [`9437c04`](https://github.com/genome-spy/genome-spy/commit/9437c0493f399ff207e2091094b38ff0a79ea0cb),
  [`6bbd52c`](https://github.com/genome-spy/genome-spy/commit/6bbd52c2e515a560b2913798cd020157613ada42),
  [`6eafb9a`](https://github.com/genome-spy/genome-spy/commit/6eafb9a536cb68309d3e09a562817d08a6ee4675),
  [`af4074e`](https://github.com/genome-spy/genome-spy/commit/af4074e69801b774013a198c6e1d0f579b6413b6),
  [`a560cca`](https://github.com/genome-spy/genome-spy/commit/a560ccaa3408f76c62a8da332def363b46205ab9),
  [`b1cf36e`](https://github.com/genome-spy/genome-spy/commit/b1cf36e0e86c8dd142b1bd9d850523f0456be88d),
  [`b7a7c32`](https://github.com/genome-spy/genome-spy/commit/b7a7c32e0b848d77acb6dd90b44b4c4a213e0ee3),
  [`6c905b5`](https://github.com/genome-spy/genome-spy/commit/6c905b5f9cc33ab75103f768a4297c2454a0c5c9),
  [`b030e3d`](https://github.com/genome-spy/genome-spy/commit/b030e3d4d6e052d519fef655fb349dd7e17204b0),
  [`1e9ec0c`](https://github.com/genome-spy/genome-spy/commit/1e9ec0c2ebf210145db909474f92d1d00753e757),
  `23c567c`,
  [`066c3fb`](https://github.com/genome-spy/genome-spy/commit/066c3fbbe35679a1c401c5ba3e13836e4458cc41),
  [`5ea83c0`](https://github.com/genome-spy/genome-spy/commit/5ea83c06d51ebfba889aefc19e88bb7618a5401f),
  [`69e9e05`](https://github.com/genome-spy/genome-spy/commit/69e9e05956a2f1a468710be52d4710b91a21546c),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`231e28d`](https://github.com/genome-spy/genome-spy/commit/231e28d2c84dfb1d6182dbe67621cc6b32c4dbfb),
  [`720650b`](https://github.com/genome-spy/genome-spy/commit/720650b0368750ebda18690437c521cb58aaa8dc),
  [`3459ea0`](https://github.com/genome-spy/genome-spy/commit/3459ea02bbcd10d3c7f56680583ce3b7d744fd78),
  [`2456589`](https://github.com/genome-spy/genome-spy/commit/2456589dbdf57b80d589ea0f28f87b01fb44fcd8),
  [`09f50e8`](https://github.com/genome-spy/genome-spy/commit/09f50e805a5c8b17a9c63bd60f9fd4426ee3d487),
  [`0cd1066`](https://github.com/genome-spy/genome-spy/commit/0cd106618fc669919d2753b91868611c7565782c),
  [`15c1bc9`](https://github.com/genome-spy/genome-spy/commit/15c1bc96d741e3e1cb0048a1f969263cd26b6669),
  [`bfa55d9`](https://github.com/genome-spy/genome-spy/commit/bfa55d9dadbdfb2205d58596b4c731617be23d34)]:
  - @genome-spy/core@1.4.0

## 1.3.0

### Minor Changes

- Add categorical membership to point selections with typed raw values, scoped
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

- Keep GenomeSpy App open while inserting, removing, or replacing its sample cohort.
  Replacement clears cohort metadata and history while preserving independent
  annotation tracks and navigation. Controls and bookmark persistence follow the
  attached cohort, with an explicit API for changing its bookmark context. Removed
  or failed views release their keyboard handlers and retained readers before their
  source URLs can be released. ([#631](https://github.com/genome-spy/genome-spy/pull/631)) [@tuner](https://github.com/tuner)
- Add a [Figwig](https://github.com/jmschrei/figwig) lazy source for multiple
  signal tracks in one file, with reactive track selection and cached,
  viewport-focused reads. The default fast mode uses approximate, zero-filled
  summaries for overviews and raw values at close zooms; `mode: "exact"`
  computes missing-aware means from raw values. `maxSummaryPixels` controls
  summary detail. The App loads typed embedded track attributes as sample
  metadata and can derive sample IDs and labels from Figwig or matrix metadata
  without a separate sample-list file. ([#617](https://github.com/genome-spy/genome-spy/pull/617), [#627](https://github.com/genome-spy/genome-spy/pull/627), [`be31682`](https://github.com/genome-spy/genome-spy/commit/be31682a6c8596f0d7342c28538bf00a19b19be4), [`c5565d6`](https://github.com/genome-spy/genome-spy/commit/c5565d606cae8a129b67e798ef273269822120ad)) [@tuner](https://github.com/tuner)
- Brush numeric ranges directly on continuous color legends and combine them with
  ordinary selection predicates across linked charts. Reaching the legend's
  numeric maximum removes the upper limit while keeping the full color key stable.
  Range brushes also work in sample-pane legends.
  Open ranges survive App bookmarks and undo/redo.
  Interval APIs read and clear shared values independently of brush hosts, and
  programmatic replacement cancels active gestures without restoring stale bounds. ([#643](https://github.com/genome-spy/genome-spy/pull/643)) [@tuner](https://github.com/tuner)

### Patch Changes

- Fix sample grouping when a group's title equals its name. Group labels now load
  without a missing-field error, allowing grouped visualizations and bookmarks to
  finish restoring. ([#617](https://github.com/genome-spy/genome-spy/pull/617)) [@tuner](https://github.com/tuner)
- Hide directories without JSON specs in the App dev server's main listing, including
  directory trees that contain only other file types. ([`215a057`](https://github.com/genome-spy/genome-spy/commit/215a057ea5c1ed1aa2962bdebd454365bb2ca3a3)) [@tuner](https://github.com/tuner)
- Parse and format genomic locations through the optional `@genome-spy/core/coordinates`
  entry, with optional validation against a locus scale's resolved assembly. App
  uses the same utilities, rejects invalid coordinate input, and leaves unknown bare
  names available for datum search. Custom contig names now take precedence over
  aliases, and locus domain readback correctly covers
  one-base views and fractional chromosome boundaries. The internal
  `Genome.parseInterval()` method was removed; use `parseCoordinates()`, which
  returns a tagged result containing chromosome-relative endpoints instead of
  whole-genome numeric offsets. Both parsers use zero-based half-open intervals. ([#616](https://github.com/genome-spy/genome-spy/pull/616)) [@tuner](https://github.com/tuner)
- Look up loaded searchable records through the optional `@genome-spy/core/search`
  entry without navigating or copying the full dataset. Bounded results include
  multiple loci, record-derived targets, and publication metadata for consumer-owned
  suggestions. App uses the shared lookup with field-labelled examples that refresh
  when opened after updates, retaining its navigation and sample-command policies.
  App Agent uses the same lookup and refreshed field examples, with explicit
  truncation metadata; coordinate parsing remains separate. ([#616](https://github.com/genome-spy/genome-spy/pull/616)) [@tuner](https://github.com/tuner)
- Updated dependencies [[`3428cd4`](https://github.com/genome-spy/genome-spy/commit/3428cd44466a024c266859208f82a36bad6cd770), [`1a2d54c`](https://github.com/genome-spy/genome-spy/commit/1a2d54c4451a297fe20cda447673e88aa81c6149), [`9685315`](https://github.com/genome-spy/genome-spy/commit/9685315993b593721c5ae6b63bfd5e1ef1711a02), [`482e9a1`](https://github.com/genome-spy/genome-spy/commit/482e9a1d42d5b6bb1c293737a9cf0b647f229f3e), [`0feddbb`](https://github.com/genome-spy/genome-spy/commit/0feddbb1d279b10f3cf6dd2e6f13ea3dcb91d275), [`c4a0701`](https://github.com/genome-spy/genome-spy/commit/c4a0701cfbe4be7f8dbe07321cc4a04c62edb446), [`ef5689d`](https://github.com/genome-spy/genome-spy/commit/ef5689d465b152ec5d4874901286fa55e9b226c3), [`e8aeae2`](https://github.com/genome-spy/genome-spy/commit/e8aeae207a71a869725393987dc32fe73db98e18), [`43e9661`](https://github.com/genome-spy/genome-spy/commit/43e96614fd405e7e699df03f6a91648c64966960), [`435721f`](https://github.com/genome-spy/genome-spy/commit/435721f53a4031107a979382cae3d1e0bc3bca84), [`be31682`](https://github.com/genome-spy/genome-spy/commit/be31682a6c8596f0d7342c28538bf00a19b19be4), [`435721f`](https://github.com/genome-spy/genome-spy/commit/435721f53a4031107a979382cae3d1e0bc3bca84), [`c5565d6`](https://github.com/genome-spy/genome-spy/commit/c5565d606cae8a129b67e798ef273269822120ad), [`074d741`](https://github.com/genome-spy/genome-spy/commit/074d741332f5c93265d761391df093f9cec4f22b), [`a126a14`](https://github.com/genome-spy/genome-spy/commit/a126a14490381c1ab8c346469eaec918bde67234), [`f7d7bd8`](https://github.com/genome-spy/genome-spy/commit/f7d7bd8c0efd120b0c3cfe9f337d06f832b7439a), [`8459b03`](https://github.com/genome-spy/genome-spy/commit/8459b03585b20fcb840cf2bc732479375a45198e), [`007d593`](https://github.com/genome-spy/genome-spy/commit/007d593020e40155e6db0cf6a6230b89152485d7), [`bdf3bcc`](https://github.com/genome-spy/genome-spy/commit/bdf3bcc08914c6f86e43d4e129690ab9ac26823f), [`d531c1f`](https://github.com/genome-spy/genome-spy/commit/d531c1faa8fa6d86652c9ae8645dfcdf499ab294), [`8bd96c8`](https://github.com/genome-spy/genome-spy/commit/8bd96c818fc403c8b5fe19317b495faf7282a77b), [`679b6b5`](https://github.com/genome-spy/genome-spy/commit/679b6b59dbb427bda3050fd8bca48c4fafb59557), [`d983873`](https://github.com/genome-spy/genome-spy/commit/d983873abaa5e21b8b7eb35e55221a6e9a19f3da), [`69a346d`](https://github.com/genome-spy/genome-spy/commit/69a346d64f5d37a9499d688f6d9f1fabfd12c882), [`69a346d`](https://github.com/genome-spy/genome-spy/commit/69a346d64f5d37a9499d688f6d9f1fabfd12c882), [`46dc40b`](https://github.com/genome-spy/genome-spy/commit/46dc40b8c4c551b532cd427dfef8097c339dd89c), [`0cf15c4`](https://github.com/genome-spy/genome-spy/commit/0cf15c46866119ae89aaeb75d3299607de5ebbb8), [`4788c08`](https://github.com/genome-spy/genome-spy/commit/4788c08b3b6b8c858eec87e689ab897cb0ffd690), [`608b6c2`](https://github.com/genome-spy/genome-spy/commit/608b6c254d2c1a15c1d376c48b4479141efdc626), [`febc402`](https://github.com/genome-spy/genome-spy/commit/febc402867c5e1a833d7b876c9909b0cb49d95b5), [`8a4075b`](https://github.com/genome-spy/genome-spy/commit/8a4075b9ca8b3294d2f543d802894bd6b3f3c478), [`8389096`](https://github.com/genome-spy/genome-spy/commit/83890960e0a955fff48fd7c76c8703d496c82546), [`1a2d54c`](https://github.com/genome-spy/genome-spy/commit/1a2d54c4451a297fe20cda447673e88aa81c6149), [`7e219a0`](https://github.com/genome-spy/genome-spy/commit/7e219a03442916d9c5042dd760a28f307d137ab7), [`ddd67a3`](https://github.com/genome-spy/genome-spy/commit/ddd67a36170b286fa1a2de952ef0201fbc5e873b), [`298123b`](https://github.com/genome-spy/genome-spy/commit/298123b87260c910f46ae7d0f6d0c469866f49cd), [`773e217`](https://github.com/genome-spy/genome-spy/commit/773e217732465d72f4a2b2f9ef22df78e2adcf2e), [`fd9dfb6`](https://github.com/genome-spy/genome-spy/commit/fd9dfb6d97139c1fa592895790e687b4fbf79573), [`a3fe658`](https://github.com/genome-spy/genome-spy/commit/a3fe6589cacb3c6650c5e78a0aca2544fab448ac), [`1bf9535`](https://github.com/genome-spy/genome-spy/commit/1bf9535058a17e06c94eb23265f14e33862bef5f), [`eb46b68`](https://github.com/genome-spy/genome-spy/commit/eb46b680824b5f12ffa251886fba0253c0b5f25d)]:
  - @genome-spy/core@1.3.0

## 1.2.0

### Minor Changes

- Add opt-in cooperative wheel behavior to Core and App embeds so ordinary wheel
  input scrolls the page or an overflowing view, while Ctrl+wheel retains chart
  navigation and authored wheel selections. Viewport and sample scrolling applies
  wheel deltas directly without added inertia and passes further scrolling outward
  at boundaries. Embedding applications provide their own Ctrl-zoom hints. ([#590](https://github.com/genome-spy/genome-spy/pull/590)) [@tuner](https://github.com/tuner)
- Add `surround` composition for annotated heatmaps, UpSet plots, and other
  layouts with aligned marginal panels. Panels share the central plot's
  corresponding x or y scale and can have surrounding panels of their own.
  Central plots align in concats, with fixed or growing surrounding panels reserved as overhang. ([#577](https://github.com/genome-spy/genome-spy/pull/577)) [@tuner](https://github.com/tuner)
- Add `facet` composition to Core and App specifications to repeat a plot by
  category in rows or columns, or wrap a single-field facet into a grid. Facets share
  scales, outer axes, and legends, with configurable headers, smooth scrolling,
  picking, tooltips, and shared pan/zoom. Explicit category domains keep empty tracks navigable.
  Child transforms run independently for each category.

  See the [facet guide](https://genomespy.app/docs/grammar/facet/) for examples. ([#560](https://github.com/genome-spy/genome-spy/pull/560)) [@tuner](https://github.com/tuner)

### Patch Changes

- Add opt-in light and dark mode support for the default theme and tooltips through
  CSS `color-scheme`, with customizable colors using `--genome-spy-*` properties.
  Appearance changes update existing visualizations while preserving zoom,
  selections, and the transparent canvas background. ([#588](https://github.com/genome-spy/genome-spy/pull/588)) [@tuner](https://github.com/tuner)
- Updated dependencies [[`b44200f`](https://github.com/genome-spy/genome-spy/commit/b44200fb16febf676685ba320a995bd3ed604f4f), [`4b23f16`](https://github.com/genome-spy/genome-spy/commit/4b23f166c8c122fec2e7a270a093f6276b5db9fa), [`74bbd7e`](https://github.com/genome-spy/genome-spy/commit/74bbd7e1315bf2d14c7f2f4b05d4e977170f74a1), [`b34836e`](https://github.com/genome-spy/genome-spy/commit/b34836e8319e844ccecbc713e4f4fb6b3403575f), [`3125069`](https://github.com/genome-spy/genome-spy/commit/3125069a70ebf9f76d26a425d8a774b1e258e2ab), [`b5128d8`](https://github.com/genome-spy/genome-spy/commit/b5128d8e3c0870529f5b9232222644be66303eea), [`5f6467a`](https://github.com/genome-spy/genome-spy/commit/5f6467aaedb01a7d4e183d6e53681642a98400a0), [`8277ae6`](https://github.com/genome-spy/genome-spy/commit/8277ae6ff8d8c22976de97ae8fc8024053df1f83), [`d455331`](https://github.com/genome-spy/genome-spy/commit/d455331f9876fae053076a9881b866ebd056917a), [`066ec03`](https://github.com/genome-spy/genome-spy/commit/066ec0306a06bdf7aa951ba028133bc75f0da110), [`5e87d39`](https://github.com/genome-spy/genome-spy/commit/5e87d39a8c10aa4433bed1e65b0a6febebf0bc10), [`bfc07d1`](https://github.com/genome-spy/genome-spy/commit/bfc07d182e915e7abdd083f9a582ac83814c46ee), [`dca83c3`](https://github.com/genome-spy/genome-spy/commit/dca83c3ae66046bea0371d2053ed33b87cfb2b75), [`835f932`](https://github.com/genome-spy/genome-spy/commit/835f93296f012217c071fdaeb75fe7889262a5f7), [`67601b9`](https://github.com/genome-spy/genome-spy/commit/67601b9e5042dbe5798f019089b2eaeb4ae5ef9d), [`54b41e0`](https://github.com/genome-spy/genome-spy/commit/54b41e021ef3196b79c897f6139cba62696195bf), [`22d005a`](https://github.com/genome-spy/genome-spy/commit/22d005a088ad0511cc17dae3b6fcbcf6b2bb7b60), [`f93a97d`](https://github.com/genome-spy/genome-spy/commit/f93a97ddfc363ae3f40866770024abe351b3c443), [`9ba7b2a`](https://github.com/genome-spy/genome-spy/commit/9ba7b2a59f265114e6999c2f187f108d25c00aa2), [`e362e1b`](https://github.com/genome-spy/genome-spy/commit/e362e1b0f3091c9372010538ea5c785f8f37798d)]:
  - @genome-spy/core@1.2.0

## 1.1.1

### Patch Changes

- [#556](https://github.com/genome-spy/genome-spy/pull/556) [`b7dcc90`](https://github.com/genome-spy/genome-spy/commit/b7dcc906ed495c67bc5073eeb05244f9f68837a8) Thanks [@tuner](https://github.com/tuner)! - WebGL rendering errors, such as invalid colors in a color scheme, now appear in
  the visualization's error box, including in the playground. Errors from
  interactive parameter and data updates, including debounced updates, are also
  displayed. Embedded visualizations report these errors through `onError` when
  provided.

  Failed `embed()` calls now reject with the original setup error. Documentation
  examples and React embeds display setup errors only once.

- Updated dependencies [[`b578ad5`](https://github.com/genome-spy/genome-spy/commit/b578ad523d094544747cb7becbb851d0e29f1309), [`8bc6275`](https://github.com/genome-spy/genome-spy/commit/8bc6275066d3bdf84f21b5a08ccc8bdf280932be), [`b7dcc90`](https://github.com/genome-spy/genome-spy/commit/b7dcc906ed495c67bc5073eeb05244f9f68837a8), [`c9803b8`](https://github.com/genome-spy/genome-spy/commit/c9803b8ff9351d7bb20243276f063c08e539e9f6), [`5ef07e4`](https://github.com/genome-spy/genome-spy/commit/5ef07e41c68077e3bcfcf28e70991319f21bdc29)]:
  - @genome-spy/core@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [[`207a33d`](https://github.com/genome-spy/genome-spy/commit/207a33dcec890b5d50fea539e6e09772e22a470c), [`25a371b`](https://github.com/genome-spy/genome-spy/commit/25a371bde98ed97d57450f2a08ae07c6612ae502), [`9e8a8d9`](https://github.com/genome-spy/genome-spy/commit/9e8a8d905bb0f21c6bf2f8a721c96e432e95b8b6)]:
  - @genome-spy/core@1.1.0

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [1.0.0](https://github.com/genome-spy/genome-spy/compare/v0.90.0...v1.0.0) (2026-10-01)

**Note:** Version bump only for package @genome-spy/app

## [0.90.0](https://github.com/genome-spy/genome-spy/compare/v0.89.0...v0.90.0) (2026-10-01)

### Bug Fixes

- **app:** avoid reloading sample tracks when sorting ([70c88c6](https://github.com/genome-spy/genome-spy/commit/70c88c6fd44aed15abb3f555e6152a2d5d8f5327)) by @tuner

### Features

- **app:** make menus and view settings accessible ([#547](https://github.com/genome-spy/genome-spy/issues/547)) ([72eded3](https://github.com/genome-spy/genome-spy/commit/72eded38dc064772609f752e3f77d1ba43ade01d)) by @tuner

## [0.89.0](https://github.com/genome-spy/genome-spy/compare/v0.88.1...v0.89.0) (2026-09-25)

### Features

- **webgpu:** add GPU path and outline font rendering ([#533](https://github.com/genome-spy/genome-spy/issues/533)) ([f4a44d6](https://github.com/genome-spy/genome-spy/commit/f4a44d60eb23d00b75867eb752ee24e898716a45)) by @tuner

## [0.88.1](https://github.com/genome-spy/genome-spy/compare/v0.88.0...v0.88.1) (2026-09-16)

**Note:** Version bump only for package @genome-spy/app

## [0.88.0](https://github.com/genome-spy/genome-spy/compare/v0.87.0...v0.88.0) (2026-09-15)

### Features

- **embed:** add scoped interaction and selection integrations ([#525](https://github.com/genome-spy/genome-spy/issues/525)) ([e4bfd0e](https://github.com/genome-spy/genome-spy/commit/e4bfd0eb158c043010c2b6271fb9248babd886f5)) by @tuner

## [0.87.0](https://github.com/genome-spy/genome-spy/compare/v0.86.0...v0.87.0) (2026-09-08)

**Note:** Version bump only for package @genome-spy/app

## [0.86.0](https://github.com/genome-spy/genome-spy/compare/v0.85.0...v0.86.0) (2026-09-03)

### Features

- **core:** add software picking to Canvas renderer ([#487](https://github.com/genome-spy/genome-spy/issues/487)) ([01c05e2](https://github.com/genome-spy/genome-spy/commit/01c05e21ff93da7a516ce871ad0c68a6a699d804)) by @tuner
- **webgpu:** add development-only WebGPU renderer ([#479](https://github.com/genome-spy/genome-spy/issues/479)) ([6538841](https://github.com/genome-spy/genome-spy/commit/6538841d9be276db7d3536dadf84644ae0ec9707)), closes [hi#zoom](https://github.com/hi/issues/zoom) [hi#cardinality](https://github.com/hi/issues/cardinality) [hi#count](https://github.com/hi/issues/count) [#362](https://github.com/genome-spy/genome-spy/issues/362) by @tuner
- **webgpu:** improve antialiasing, compositing, and raster export ([#498](https://github.com/genome-spy/genome-spy/issues/498)) ([ea2c7fc](https://github.com/genome-spy/genome-spy/commit/ea2c7fc68336846ad1f05997382b11f4da12d65c)) by @tuner

### Performance Improvements

- **core:** materialize mark properties ([476ee62](https://github.com/genome-spy/genome-spy/commit/476ee623a528c1e965b4f593614393d7b2603f0d)) by @tuner

## [0.85.0](https://github.com/genome-spy/genome-spy/compare/v0.84.0...v0.85.0) (2026-08-19)

### Bug Fixes

- **core:** namespace tooltip CSS class ([8a241e6](https://github.com/genome-spy/genome-spy/commit/8a241e68488bf928b9496f3b71991dd7531ffafd)) by @tuner
- **test:** remove expected Vitest console noise ([272c7ac](https://github.com/genome-spy/genome-spy/commit/272c7acee23e4c085644b19e59b6e258299aea72)) by @tuner

### Features

- **core:** add Canvas2D compatibility renderer ([#473](https://github.com/genome-spy/genome-spy/issues/473)) ([1c7a948](https://github.com/genome-spy/genome-spy/commit/1c7a9489184eb709a6f385471c531d44bbe7db45)) by @tuner

## [0.84.0](https://github.com/genome-spy/genome-spy/compare/v0.83.1...v0.84.0) (2026-08-11)

### Bug Fixes

- **app:** host summary legends in sample pane ([00cce57](https://github.com/genome-spy/genome-spy/commit/00cce5728d6eb527b626429bb0fee06a895706ee)) by @tuner

### Features

- add publication-quality SVG export ([#457](https://github.com/genome-spy/genome-spy/issues/457)) ([5efb1a3](https://github.com/genome-spy/genome-spy/commit/5efb1a3746decb0e1dbbcd4434147f62504093ba)) by @tuner
- **core:** add responsive legend wrapping ([#467](https://github.com/genome-spy/genome-spy/issues/467)) ([b4bb5c4](https://github.com/genome-spy/genome-spy/commit/b4bb5c4b98ca1694bd5fc125fbeba511a673249f)) by @tuner

## [0.83.1](https://github.com/genome-spy/genome-spy/compare/v0.83.0...v0.83.1) (2026-08-06)

**Note:** Version bump only for package @genome-spy/app

## [0.83.0](https://github.com/genome-spy/genome-spy/compare/v0.82.0...v0.83.0) (2026-08-06)

### Features

- **core:** load binary named datasets without rebuilding views ([#456](https://github.com/genome-spy/genome-spy/issues/456)) ([5f2f8a0](https://github.com/genome-spy/genome-spy/commit/5f2f8a0a04ab4d4b1f53d99552d23df7b670cb10)) by @tuner

## [0.82.0](https://github.com/genome-spy/genome-spy/compare/v0.81.0...v0.82.0) (2026-08-03)

### Bug Fixes

- **app:** show root parameters in view settings ([f1aedf9](https://github.com/genome-spy/genome-spy/commit/f1aedf9849a2fd7d141bd91db97008bc19b6044e)) by @tuner

### Features

- **core:** add Arrow IPC data loading ([b39a905](https://github.com/genome-spy/genome-spy/commit/b39a90547bb39479f4617b175af340ce6ed93fdf)), closes [#445](https://github.com/genome-spy/genome-spy/issues/445) by @tuner
- **core:** add view-level overhang reservation ([#450](https://github.com/genome-spy/genome-spy/issues/450)) ([f761eff](https://github.com/genome-spy/genome-spy/commit/f761eff02cd9bdefe6ce498800b31c1ca1ec6e2b)) by @tuner

## [0.81.0](https://github.com/genome-spy/genome-spy/compare/v0.80.0...v0.81.0) (2026-07-27)

### Bug Fixes

- **app:** remove rendered metadata group titles ([bb6ed9c](https://github.com/genome-spy/genome-spy/commit/bb6ed9c8b9901642f34668d7d8f448ccacda46d1)) by @tuner
- **core:** reload unavailable lazy data ([a3b6815](https://github.com/genome-spy/genome-spy/commit/a3b68150207422c2a4660be69bcba8c0a8fca627)) by @tuner

### Features

- **core:** add lexically scoped named datasets ([#442](https://github.com/genome-spy/genome-spy/issues/442)) ([b0b1c51](https://github.com/genome-spy/genome-spy/commit/b0b1c516d72f0d6bbd48137020d43d55f6103e15)) by @tuner
- **core:** add numeric param transitions ([#435](https://github.com/genome-spy/genome-spy/issues/435)) ([6ea4e64](https://github.com/genome-spy/genome-spy/commit/6ea4e64606ac8bc41342593fc45f3a577d6c2dc9)) by @tuner
- **core:** support ExprRef view sizing ([dd2f3db](https://github.com/genome-spy/genome-spy/commit/dd2f3db2b6b191aeb1904fe06f491f1fe4b21f2d)) by @tuner
- **docs:** embed App examples in documentation ([#441](https://github.com/genome-spy/genome-spy/issues/441)) ([68e0084](https://github.com/genome-spy/genome-spy/commit/68e008468b79d068becf4f8f8e6ed722b6343f90)) by @tuner

## [0.80.0](https://github.com/genome-spy/genome-spy/compare/v0.79.1...v0.80.0) (2026-07-02)

### Bug Fixes

- **inspector:** use embed debug host ([9c12121](https://github.com/genome-spy/genome-spy/commit/9c12121a6882b7e047e2bc6f9a57a9ceed7223a3)) by @tuner

## [0.79.1](https://github.com/genome-spy/genome-spy/compare/v0.79.0...v0.79.1) (2026-06-26)

**Note:** Version bump only for package @genome-spy/app

## [0.79.0](https://github.com/genome-spy/genome-spy/compare/v0.78.0...v0.79.0) (2026-06-26)

### Bug Fixes

- **app:** avoid duplicate SampleView grid chrome ([2d4ce75](https://github.com/genome-spy/genome-spy/commit/2d4ce7574122fc98d4dfd3b544f7748db3015077)) by @tuner
- **app:** clarify matched retention wording ([de96d28](https://github.com/genome-spy/genome-spy/commit/de96d28329cecc52a00c821e3fbbf8e04783cf67)) by @tuner
- **app:** clip metadata rows below titles ([be1e271](https://github.com/genome-spy/genome-spy/commit/be1e271280c8f02ac4dc374654abb5d63b07fa07)) by @tuner
- **app:** defer size legend layout data during peek ([cde9e20](https://github.com/genome-spy/genome-spy/commit/cde9e2099446512733175d46691701655e4ac3ff)) by @tuner
- **app:** handle zero-height SampleView rendering ([a644526](https://github.com/genome-spy/genome-spy/commit/a64452662db4150302b29d6bf3d9e39e80c0f605)) by @tuner
- **app:** hide redundant legend in bar plot ([1e35fa4](https://github.com/genome-spy/genome-spy/commit/1e35fa46d60c6687313c6eec371a3244e938f5ae)) by @tuner
- **app:** refine first-sample wording ([f0f5a44](https://github.com/genome-spy/genome-spy/commit/f0f5a4467958b4016b89a336eba0f6b8fad42055)) by @tuner
- **app:** stabilize middle sample axis selection ([b6ba512](https://github.com/genome-spy/genome-spy/commit/b6ba512881f6a617531de02d249cdb55d76a59f4)) by @tuner
- **core:** avoid redundant buffered viewport setup ([97d244f](https://github.com/genome-spy/genome-spy/commit/97d244fbf4c741078a07aa4d92b23c8e09489bf9)) by @tuner
- **core:** coalesce layout reflows ([d4d8afd](https://github.com/genome-spy/genome-spy/commit/d4d8afd1591c0e54657e13a842268ae0b2411ffb)) by @tuner
- **core:** collapse inactive stacked legends ([cc6f58e](https://github.com/genome-spy/genome-spy/commit/cc6f58e4f69a18dd2335ffcf344fadfe83971fd9)) by @tuner
- preserve clipped axis chrome ([a9acc6d](https://github.com/genome-spy/genome-spy/commit/a9acc6d7c5304b0ce0b280ce7c26b0c35d1f6c6c)) by @tuner

### Features

- **app:** add SampleView y-axis lanes ([#404](https://github.com/genome-spy/genome-spy/issues/404)) ([7430c76](https://github.com/genome-spy/genome-spy/commit/7430c76f1fef551462d2743662fbd52128e4b151)) by @tuner
- **app:** group attribute grouping actions ([5c97a06](https://github.com/genome-spy/genome-spy/commit/5c97a0687b3d165bb61dece20011167392a9e6a1)) by @tuner
- **app:** group retain-by-order actions ([0068be7](https://github.com/genome-spy/genome-spy/commit/0068be794a69b49f42aa4967730d70443fc6e5f0)) by @tuner
- **app:** organize attribute filter menu ([77f2f24](https://github.com/genome-spy/genome-spy/commit/77f2f24754e05833a747fb495eb97b1f6313faf9)) by @tuner
- **app:** refine attribute action menus ([4891158](https://github.com/genome-spy/genome-spy/commit/48911588cac2f144d7acc301a5dfdd3533e2aa97)) by @tuner
- **app:** support ascending sample sorting ([7174cf3](https://github.com/genome-spy/genome-spy/commit/7174cf397888d9dd141c77989257c5b4e5c73963)) by @tuner
- **core:** add public view mutation API ([#422](https://github.com/genome-spy/genome-spy/issues/422)) ([4e60399](https://github.com/genome-spy/genome-spy/commit/4e60399c319a0e12bce861ad01cca426bd3e44af)) by @tuner
- **core:** add view-level axis and legend config ([52ce5f6](https://github.com/genome-spy/genome-spy/commit/52ce5f62ee5d26489fd2ee01d39a7d05da9ce5f6)) by @tuner
- **core:** cull axis labels by visible range ([#407](https://github.com/genome-spy/genome-spy/issues/407)) ([f822509](https://github.com/genome-spy/genome-spy/commit/f822509728dd1637721fb6e1f230c9eb6509bc32)) by @tuner
- **core:** legends ([#409](https://github.com/genome-spy/genome-spy/issues/409)) ([e4ba9fa](https://github.com/genome-spy/genome-spy/commit/e4ba9faaab2084a228685c2044e0151871c82a46)) by @tuner
- **core:** reactive multi-url data sources ([#403](https://github.com/genome-spy/genome-spy/issues/403)) ([b9bdeb2](https://github.com/genome-spy/genome-spy/commit/b9bdeb2f96e5e8afe5e84374a096cf7be4cdcd07)) by @tuner
- **core:** reserve layout space for view titles ([#418](https://github.com/genome-spy/genome-spy/issues/418)) ([742729a](https://github.com/genome-spy/genome-spy/commit/742729ae1728757385106b12154dc587bab0ecd8)) by @tuner
- **core:** support inside axes ([#405](https://github.com/genome-spy/genome-spy/issues/405)) ([ebccf77](https://github.com/genome-spy/genome-spy/commit/ebccf77294463b890f05ed25b6fc2b9ed984ebde)) by @tuner
- **core:** support Vega-Lite-style view size defaults ([#421](https://github.com/genome-spy/genome-spy/issues/421)) ([657892c](https://github.com/genome-spy/genome-spy/commit/657892cb725282c516edfeab2e7776488a43ec56)) by @tuner
- **inspector:** add GenomeSpy runtime inspector ([#425](https://github.com/genome-spy/genome-spy/issues/425)) ([0151c5d](https://github.com/genome-spy/genome-spy/commit/0151c5db16b825af760a9fbedb3a4f4df838c7a1)) by @tuner

## [0.78.0](https://github.com/genome-spy/genome-spy/compare/v0.77.0...v0.78.0) (2026-06-11)

### Bug Fixes

- **app:** handle initially hidden sample labels ([f6b29d3](https://github.com/genome-spy/genome-spy/commit/f6b29d3c2ed3dbd8014b05ff1e1c11922d037297)) by @tuner
- **app:** remove bookmark timestamps ([6b13e3b](https://github.com/genome-spy/genome-spy/commit/6b13e3bd02e6302a864b98cb67fc8aae250e41d1)) by @tuner
- **app:** resolve bookmark note assets from remote source ([9e8a89f](https://github.com/genome-spy/genome-spy/commit/9e8a89f419953b708c87fafede57881d7fdddc33)) by @tuner
- **app:** wait for metadata before bookmark replay ([b3a6edb](https://github.com/genome-spy/genome-spy/commit/b3a6edbf65e0c5c20033cd2090437ad02d36c2ac)) by @tuner

### Features

- **app:** bookmarkable plots ([#402](https://github.com/genome-spy/genome-spy/issues/402)) ([9072c04](https://github.com/genome-spy/genome-spy/commit/9072c0499c75cfdc42c6f2f2d7c734398a08d684)) by @tuner

## [0.77.0](https://github.com/genome-spy/genome-spy/compare/v0.76.0...v0.77.0) (2026-06-04)

### Bug Fixes

- **app-agent:** guide recovery from missing attributes ([0832af2](https://github.com/genome-spy/genome-spy/commit/0832af22d1673b4045ec226ca1c50d1bd8db5f4d)) by @tuner
- **app:** avoid double-counting sample sidebar width ([44b6ff7](https://github.com/genome-spy/genome-spy/commit/44b6ff719a47f4fb192df8ada13bd2a1e8807f91)) by @tuner
- **app:** blur focus when hiding side panels ([83aa0bb](https://github.com/genome-spy/genome-spy/commit/83aa0bb793772b3eca2d6d8cabe30e98cdb556c4)) by @tuner
- **app:** shorten metadata attribute menu labels ([f8e0fad](https://github.com/genome-spy/genome-spy/commit/f8e0fad6ea6b1ca65a1cae0a2c7a35c3b367bb4a)) by @tuner

### Features

- **app-agent:** compact sample attributes in agent context ([cbf2dbb](https://github.com/genome-spy/genome-spy/commit/cbf2dbbc6421072589b0c9d4a5afc209b565558d)) by @tuner
- **app-agent:** expose metadata sources to agent ([433bdf9](https://github.com/genome-spy/genome-spy/commit/433bdf9068afc36ce8c7e338a5452ad8a0864477)) by @tuner
- **app:** add sample group-level actions ([#380](https://github.com/genome-spy/genome-spy/issues/380)) ([623d23b](https://github.com/genome-spy/genome-spy/commit/623d23bf071e56b4726fb39de2f4a75c7c27d353)) by @tuner
- **app:** configure sample layout ([2e94a77](https://github.com/genome-spy/genome-spy/commit/2e94a7759b853e2129676b71b2606514dac1108c)) by @tuner
- **app:** show missing metadata cells ([4f14867](https://github.com/genome-spy/genome-spy/commit/4f14867197841727a912c6bbf354798bb053378c)) by @tuner
- **core:** autoscroll tooltip containers ([08c1f19](https://github.com/genome-spy/genome-spy/commit/08c1f1970cd5aa4336b8fcc0ea91e1ac096f40cb)) by @tuner
- **core:** expose params in embed api ([0b45810](https://github.com/genome-spy/genome-spy/commit/0b45810a69a36bb1dc627233c0800442c2dd75c3)) by @tuner

## [0.76.0](https://github.com/genome-spy/genome-spy/compare/v0.75.0...v0.76.0) (2026-05-25)

### Bug Fixes

- **app-agent:** include metadata colors in attribute summaries ([ee71984](https://github.com/genome-spy/genome-spy/commit/ee719846c0d44c6eb09ebacc40486e76f2c3d1c1)) by @tuner
- **app-agent:** materialize chat summary set entries ([af4e28e](https://github.com/genome-spy/genome-spy/commit/af4e28e2d744ca84f3dbd4dac9b1039c6419831e)) by @tuner
- **app-agent:** split app agent subpath bundles ([ab374c0](https://github.com/genome-spy/genome-spy/commit/ab374c0f936006d646e4de671c7994b9bcf517bc)) by @tuner
- **app:** apply derived metadata scale defaults in actions ([ef27a7e](https://github.com/genome-spy/genome-spy/commit/ef27a7eb0da95ec2afa9335d7a6c647e403f58b3)) by @tuner
- **app:** avoid materializing inferred metadata scales ([db6ae89](https://github.com/genome-spy/genome-spy/commit/db6ae8946389e2e45e5fe862a0724e911b18e6f7)) by @tuner
- **app:** block sidebar zoom and pan interactions ([6b0a2be](https://github.com/genome-spy/genome-spy/commit/6b0a2be9be76438eb3ba3a050ab9c672d3b4b2f8)) by @tuner
- **app:** include sample pane axes in zoom hit testing ([5d603c0](https://github.com/genome-spy/genome-spy/commit/5d603c0c20c1db080c65b34144fa9ea44d63f3fe)) by @tuner
- **app:** keep threshold group titles aligned ([3648568](https://github.com/genome-spy/genome-spy/commit/3648568c9c11bfcaf002aa9b91309449623a6fb2)) by @tuner
- **app:** tidy sample sidebar spacing ([9a3a568](https://github.com/genome-spy/genome-spy/commit/9a3a5683fce05db1b174e776de84e40da988d217)) by @tuner

### Features

- **app-agent:** add intent action type docs tool ([#376](https://github.com/genome-spy/genome-spy/issues/376)) ([10943f8](https://github.com/genome-spy/genome-spy/commit/10943f8afbde25935fdf2c703624154dbb14c91c)) by @tuner
- **app-agent:** characterize sample attribute plots ([#371](https://github.com/genome-spy/genome-spy/issues/371)) ([ba35669](https://github.com/genome-spy/genome-spy/commit/ba3566955641ccceeb028423107741e3c91b2002)) by @tuner
- **app-agent:** dock agent chat panel ([#379](https://github.com/genome-spy/genome-spy/issues/379)) ([479b120](https://github.com/genome-spy/genome-spy/commit/479b120f74c66f4558f8ad679c7a32422e7abc33)) by @tuner
- **app:** add histogram threshold comparison input ([703d69c](https://github.com/genome-spy/genome-spy/commit/703d69c2825b0f8aecbc8496421f616d5b5ecccf)) by @tuner
- **app:** add metadata semantic types ([a05dee1](https://github.com/genome-spy/genome-spy/commit/a05dee16a010f8865f4351cb0905ca289dd5d34d)) by @tuner
- **app:** derive metadata from feature-filtered interval aggregation ([#375](https://github.com/genome-spy/genome-spy/issues/375)) ([e778f4c](https://github.com/genome-spy/genome-spy/commit/e778f4cba92b68e9920a9f55519db78eced58e1d)) by @tuner
- **app:** introduce experimental app-agent ([#368](https://github.com/genome-spy/genome-spy/issues/368)) ([429acd7](https://github.com/genome-spy/genome-spy/commit/429acd717ab35881231f9bd3d034bccbba4c9eaa)) by @tuner
- **app:** retain categories by attribute condition ([#374](https://github.com/genome-spy/genome-spy/issues/374)) ([8446168](https://github.com/genome-spy/genome-spy/commit/844616822fb05f56d10f374a160365fabbf43f3a)) by @tuner
- **app:** support custom threshold group titles ([93884c8](https://github.com/genome-spy/genome-spy/commit/93884c8dbc1e7d269551f7659805844406702c37)) by @tuner
- surface metadata descriptions ([82ed12f](https://github.com/genome-spy/genome-spy/commit/82ed12f52410de42b26b01124a810c37ef900955)) by @tuner

## [0.75.0](https://github.com/genome-spy/genome-spy/compare/v0.74.0...v0.75.0) (2026-03-27)

### Bug Fixes

- **app:** enable sample actions for data with categorical `x` scale ([#366](https://github.com/genome-spy/genome-spy/issues/366)) ([cef7054](https://github.com/genome-spy/genome-spy/commit/cef70542f510adb7844c96ecdf54127f8dfecf2e)) by @tuner
- **app:** suppress metadata tooltip during drag ([12f21a5](https://github.com/genome-spy/genome-spy/commit/12f21a5390475be04d10c05f18c5bd1430bb95ab)) by @tuner

### Features

- **core:** support explicit columns for headerless dsv ([503c68a](https://github.com/genome-spy/genome-spy/commit/503c68a2dcb4b1ffe86fdce7d16e1e23409370dd)) by @tuner

## [0.74.0](https://github.com/genome-spy/genome-spy/compare/v0.73.0...v0.74.0) (2026-03-24)

### Bug Fixes

- **app:** baseline extracted samples in provenance ([c06bdc5](https://github.com/genome-spy/genome-spy/commit/c06bdc53723ab7432d32b0ef1d22126c66579eef)) by @tuner
- **app:** hide sample label tooltip fields ([85f1c15](https://github.com/genome-spy/genome-spy/commit/85f1c15b58a2c701bad771fa702d8aa16ad94af7)) by @tuner
- **core:** flush aggregate batches per facet ([e358757](https://github.com/genome-spy/genome-spy/commit/e358757aa41257d9777cbc8552c66bf9af8911bb)) by @tuner
- **core:** preserve explicit size params in descendants ([7a01cf6](https://github.com/genome-spy/genome-spy/commit/7a01cf65f2f0743b877b6cc45f24ce6e54635f2d)) by @tuner
- **core:** scope injected container styles ([7050a8f](https://github.com/genome-spy/genome-spy/commit/7050a8f8b4dd1dbdb433cdbb8d561fee47fa2eb8)), closes [#244](https://github.com/genome-spy/genome-spy/issues/244) by @tuner
- **test:** silence expected warning cases ([3760587](https://github.com/genome-spy/genome-spy/commit/3760587e0911cd77b3e8478f5bd4224a1aafc1ee)) by @tuner

### Features

- **app:** infer sample label width from measured text ([c2ad4a1](https://github.com/genome-spy/genome-spy/commit/c2ad4a19c1c2a6d875fec4b7894dfc6094690daf)) by @tuner
- **core:** add lean minimal entrypoint and trim optional loaders ([#365](https://github.com/genome-spy/genome-spy/issues/365)) ([90e5ccf](https://github.com/genome-spy/genome-spy/commit/90e5ccffebdded158eb976da25b654151d503d10)) by @tuner

## [0.73.0](https://github.com/genome-spy/genome-spy/compare/v0.72.0...v0.73.0) (2026-03-12)

### Bug Fixes

- **app:** refresh hidden summaries on visibility restore ([b0d4490](https://github.com/genome-spy/genome-spy/commit/b0d4490a19f6b2463d6fff2a271a4293f992ad7b)), closes [#342](https://github.com/genome-spy/genome-spy/issues/342) by @tuner
- **core:** allow page wheel scroll on non-zoomable views, capture when zoomable ([99685dc](https://github.com/genome-spy/genome-spy/commit/99685dc4668585d68b8cde987f0419cf02b7e31b)) by @tuner

### Features

- **core:** add interval brushing-and-linking with selection-driven scale domains ([#343](https://github.com/genome-spy/genome-spy/issues/343)) ([6db392d](https://github.com/genome-spy/genome-spy/commit/6db392d0e3b27287bdeda8be319a78618faaa714)) by @tuner
- **core:** support multi-assembly locus scales and modernize assembly configuration ([#351](https://github.com/genome-spy/genome-spy/issues/351)) ([ce61278](https://github.com/genome-spy/genome-spy/commit/ce61278ea13160bd982f098aeea096401ee78009)) by @tuner
- reorganize shared examples across docs, playground, and screenshot tooling ([#354](https://github.com/genome-spy/genome-spy/issues/354)) ([0be3e10](https://github.com/genome-spy/genome-spy/commit/0be3e10e4e7bcd3b57dc803e65934d0bcb23008a)) by @tuner

## [0.72.0](https://github.com/genome-spy/genome-spy/compare/v0.71.0...v0.72.0) (2026-02-25)

### Features

- **app:** add provenance-aware related-item point selection expansion ([#335](https://github.com/genome-spy/genome-spy/issues/335)) ([a960c90](https://github.com/genome-spy/genome-spy/commit/a960c9000ab8904f1c47483a9417fd181c009483)) by @tuner

## [0.71.0](https://github.com/genome-spy/genome-spy/compare/v0.70.0...v0.71.0) (2026-02-24)

### Bug Fixes

- **app:** align jsconfig with test type-check config ([8281ad3](https://github.com/genome-spy/genome-spy/commit/8281ad318fcd9bad9b1d661fc5e01875dec43208)) by @tuner
- **app:** disambiguate provenance labels by import scope ([7587af0](https://github.com/genome-spy/genome-spy/commit/7587af0dfbf6b2f9df6dc7c9be5e0a1b09b109d0)) by @tuner
- **app:** keep view highlight in sync with visibility toggles ([2045745](https://github.com/genome-spy/genome-spy/commit/204574501e92bd081c50db222d861b494db7cf60)) by @tuner
- **app:** make test:tsc check source and tests ([819e91b](https://github.com/genome-spy/genome-spy/commit/819e91b7dc5013fd919b8f2b5b18e2b240ef4615)) by @tuner
- **app:** parent summary views under summary container ([b6aa355](https://github.com/genome-spy/genome-spy/commit/b6aa355baad55728989792abf2d4ed4178320b6c)) by @tuner
- **app:** require fresh hover for view highlight after toggles ([699046c](https://github.com/genome-spy/genome-spy/commit/699046c5d3397e819fc32fb4b54c2e664c6894ff)) by @tuner
- **app:** saveImageDialog sizing ([116df34](https://github.com/genome-spy/genome-spy/commit/116df34a97eee05b61639c9ad08c8485c5701c73)) by @tuner
- **app:** support delimiter commit in metadata multi-select ([a2724d1](https://github.com/genome-spy/genome-spy/commit/a2724d15dcd314c839b95c46d47a1eae82c28776)) by @tuner
- **app:** type-check app tests without publishing test typings ([3745374](https://github.com/genome-spy/genome-spy/commit/37453749f5142743943ad0a800bcc966845565f9)) by @tuner
- **core:** resolve scoped selectors by data ancestry ([81a9838](https://github.com/genome-spy/genome-spy/commit/81a9838373cd319ac2fcb1dddf86fb8d5c33c7b1)) by @tuner

### Features

- **app:** add radio groups for configurable visibility ([#332](https://github.com/genome-spy/genome-spy/issues/332)) ([99f44e0](https://github.com/genome-spy/genome-spy/commit/99f44e05efc53709ad5e3f0657b374dc1b74b055)) by @tuner
- **app:** show GenomeSpy version in the toolbar ([123a252](https://github.com/genome-spy/genome-spy/commit/123a25205445534db9af79e7e87883b278de5552)) by @tuner
- **core:** add smooth WASD keyboard pan/zoom navigation ([#333](https://github.com/genome-spy/genome-spy/issues/333)) ([46f3e7b](https://github.com/genome-spy/genome-spy/commit/46f3e7b66bb120a026f51bf8213c1f110a73fc49)) by @tuner

## [0.70.0](https://github.com/genome-spy/genome-spy/compare/v0.69.1...v0.70.0) (2026-02-17)

### Bug Fixes

- **app:** fallback action labels for missing sample attributes ([17012e2](https://github.com/genome-spy/genome-spy/commit/17012e222ca3ea77b76c7a9cb0826e934667a8a4)) by @tuner
- **app:** improve multiselect blur and escape behavior ([0807328](https://github.com/genome-spy/genome-spy/commit/0807328a23e7d295751d529c25aecdfe8c5dac3c)) by @tuner
- **app:** indicate hidden view children in visibility menu ([70cc52c](https://github.com/genome-spy/genome-spy/commit/70cc52c598da1a9a28fb5453312c539fd930daef)) by @tuner
- **app:** make metadata def merges idempotent ([fc0cc8f](https://github.com/genome-spy/genome-spy/commit/fc0cc8f80bd474c2e33ea348dbb2eca8451bc831)) by @tuner
- **app:** polish metadata source import dialog alerts ([c95db04](https://github.com/genome-spy/genome-spy/commit/c95db0489afbf978bb4e84099c49e7ac45a00e8b)) by @tuner
- **app:** refresh metadata suggestions after source columns load ([a8da18d](https://github.com/genome-spy/genome-spy/commit/a8da18d3493412a91d04c919bcc974188c1bdf7e)) by @tuner
- **app:** respect cleared metadata group path and root defaults ([fc8eb81](https://github.com/genome-spy/genome-spy/commit/fc8eb816aeb01f7bc5de1025841cd12063fea534)) by @tuner
- **app:** restore metadata hierarchy in view settings menu ([c0a5584](https://github.com/genome-spy/genome-spy/commit/c0a558420649ccf076cd5c51904e077a11d0787e)) by @tuner

### Features

- **app:** metadata sources for expression data and others ([#329](https://github.com/genome-spy/genome-spy/issues/329)) ([b650c60](https://github.com/genome-spy/genome-spy/commit/b650c60dc9cda698e0b18fbaf4926e68f54bc4fc)) by @tuner
- **app:** typeahead multiselect for better UX in metadata import ([#330](https://github.com/genome-spy/genome-spy/issues/330)) ([e127892](https://github.com/genome-spy/genome-spy/commit/e127892f6423dc0039778e99f34e118a1d93525f)) by @tuner

## [0.69.1](https://github.com/genome-spy/genome-spy/compare/v0.69.0...v0.69.1) (2026-02-12)

**Note:** Version bump only for package @genome-spy/app

## [0.69.0](https://github.com/genome-spy/genome-spy/compare/v0.68.0...v0.69.0) (2026-02-12)

### Bug Fixes

- **app:** clear legacy visibility overrides on restore ([44fd563](https://github.com/genome-spy/genome-spy/commit/44fd563b9e23a498e323e8a0d86a6ee0e227e796)) by @tuner
- **app:** missing icon for "set value" param action ([324a955](https://github.com/genome-spy/genome-spy/commit/324a95532969911b7b121fbc0fa7f5d19c606e14)) by @tuner

### Features

- **core:** add multiscale semantic zoom composition ([#326](https://github.com/genome-spy/genome-spy/issues/326)) ([8399ce5](https://github.com/genome-spy/genome-spy/commit/8399ce564f38a5f46f97e81f733945b4173ea213)), closes [#258](https://github.com/genome-spy/genome-spy/issues/258) by @tuner

## [0.68.0](https://github.com/genome-spy/genome-spy/compare/v0.67.0...v0.68.0) (2026-02-09)

### Bug Fixes

- **app:** close stale bookmark info boxes ([0353459](https://github.com/genome-spy/genome-spy/commit/03534590d847bae3aa985efa543ba496cbb87f07)) by @tuner
- **app:** escape dotted metadata field names ([b5e1314](https://github.com/genome-spy/genome-spy/commit/b5e131486821b5a095b73b6b9b15567a0d050281)) by @tuner
- **app:** layout size invalidation ([#316](https://github.com/genome-spy/genome-spy/issues/316)) ([e133f02](https://github.com/genome-spy/genome-spy/commit/e133f02c90503a4bb678bbd2f9d43ebb00c7b94d)) by @tuner
- **app:** prefill derived metadata scale ([cd66bd9](https://github.com/genome-spy/genome-spy/commit/cd66bd9bd6b34a17ba7ab19b339ee7a195a48121)) by @tuner
- **app:** primary dialog action behavior ([3fac120](https://github.com/genome-spy/genome-spy/commit/3fac1207a333b037aa76a4b7a602448f21e5ce17)) by @tuner
- **app:** reconfigure metadata color domains after restore ([2882684](https://github.com/genome-spy/genome-spy/commit/288268415f2bc846503015d43ca990cb2a777df3)) by @tuner
- **app:** sampleView content height ([10ca22f](https://github.com/genome-spy/genome-spy/commit/10ca22f1fc004954fbb01ff0107ba959b7f9c907)) by @tuner
- **app:** zero-length segment features in view attributes ([00de370](https://github.com/genome-spy/genome-spy/commit/00de3701b6c69f2d1605ca1c2986ff99cc04fba2)) by @tuner

### Features

- **app:** add derived metadata workflow for view attributes ([#317](https://github.com/genome-spy/genome-spy/issues/317)) ([d860206](https://github.com/genome-spy/genome-spy/commit/d86020626c4adfa7c994d83bf2a1798070a7d1ec)) by @tuner
- **app:** async intent pipeline with metadata readiness + bookmark recovery ([#318](https://github.com/genome-spy/genome-spy/issues/318)) ([266c505](https://github.com/genome-spy/genome-spy/commit/266c50544f36da8a1d5ffead73e887d89e66e229)) by @tuner
- **app:** box, scatter, and bar plots for exploratory analysis ([#315](https://github.com/genome-spy/genome-spy/issues/315)) ([62a6269](https://github.com/genome-spy/genome-spy/commit/62a62691e59f9a7a4b8fc62c9aed66be9f8c1570)) by @tuner
- **app:** clarify custom groups dialog ([63a6e00](https://github.com/genome-spy/genome-spy/commit/63a6e00f701a548d0772ad33ca08f2a954e2f783)) by @tuner
- **app:** integrate selections (point and brush) into provenance ([#322](https://github.com/genome-spy/genome-spy/issues/322)) ([e320437](https://github.com/genome-spy/genome-spy/commit/e320437cd13e6237c2b4cf0edf4a38393ea5ea8c)) by @tuner
- **app:** resolve aggregate intervals from active selections ([#323](https://github.com/genome-spy/genome-spy/issues/323)) ([903c0d5](https://github.com/genome-spy/genome-spy/commit/903c0d58014c36f9d35e5b3b59b2583d0b398778)) by @tuner
- support multi-field search metadata channels ([766a5c5](https://github.com/genome-spy/genome-spy/commit/766a5c5954c9c1f8767f62d1a847048f467e5223)) by @tuner
- view selectors, scoped visibility, and selector validation ([#321](https://github.com/genome-spy/genome-spy/issues/321)) ([e211858](https://github.com/genome-spy/genome-spy/commit/e2118589337c0f192ceb13afbdc82b87d1d595da)) by @tuner

### Performance Improvements

- **app:** optimize `combineSampleMetadata` ([7482154](https://github.com/genome-spy/genome-spy/commit/7482154ecf55622c21f1585eb8e6384c261038e2)) by @tuner
- **app:** prevent unnecessary propagations in `mergeFacets` transform ([acce0c2](https://github.com/genome-spy/genome-spy/commit/acce0c2988a0a73d84a428b79741990180a39be3)) by @tuner
- **app:** remove unnecessary scale reconfiguration ([107fd36](https://github.com/genome-spy/genome-spy/commit/107fd364e0a84439edaca48986891b2e798d93db)) by @tuner
- **app:** skip unnecessary scale reconfiguration ([b2acff2](https://github.com/genome-spy/genome-spy/commit/b2acff27388cc22f5e13f405f2fad8b9b9768513)) by @tuner
- **app:** speed sample metadata updates ([04130d8](https://github.com/genome-spy/genome-spy/commit/04130d853a4d0e3c91677c7797600ced73304913)) by @tuner
- **app:** speed up sample layout rendering ([#313](https://github.com/genome-spy/genome-spy/issues/313)) ([a01dbce](https://github.com/genome-spy/genome-spy/commit/a01dbce17d07b3da1618787aedf81cfa3bf0ebb7)) by @tuner
- **app:** update only range of sampleGroupView when necessary ([2e573b9](https://github.com/genome-spy/genome-spy/commit/2e573b9aab23d7a8dacdd28ae8b66267dbb4207c)) by @tuner

## [0.67.0](https://github.com/genome-spy/genome-spy/compare/v0.66.1...v0.67.0) (2026-01-21)

### Bug Fixes

- **app:** restore visibility before data init ([281573e](https://github.com/genome-spy/genome-spy/commit/281573edc84749d136d48556e4ca46966d6021a8))

### Features

- **app:** interval-based sample actions ([#310](https://github.com/genome-spy/genome-spy/issues/310)) ([3c9fecc](https://github.com/genome-spy/genome-spy/commit/3c9fecc84f941d899c6d3202b672b6b344dc2487))
- **core:** lazy initialize hidden subtrees + stabilize categorical encoding ([#311](https://github.com/genome-spy/genome-spy/issues/311)) ([0455285](https://github.com/genome-spy/genome-spy/commit/0455285b0009bbc38be7e680ad3a51cde17620e7))

## [0.66.1](https://github.com/genome-spy/genome-spy/compare/v0.66.0...v0.66.1) (2026-01-19)

**Note:** Version bump only for package @genome-spy/app

## [0.66.0](https://github.com/genome-spy/genome-spy/compare/v0.65.0...v0.66.0) (2026-01-19)

### Bug Fixes

- resolve linting and TypeScript errors ([e20514d](https://github.com/genome-spy/genome-spy/commit/e20514d77a7a131c1866684b5ef7ffb442be5f3a)) by @tuner

### Features

- **app:** add scrollbar to SampleView ([#309](https://github.com/genome-spy/genome-spy/issues/309)) ([7bc9de1](https://github.com/genome-spy/genome-spy/commit/7bc9de1a1332ca2036de2bc464ea6ffdb0b6f1fc)) by @tuner
- **core:** dynamic container mutations for concat/layer views ([#307](https://github.com/genome-spy/genome-spy/issues/307)) ([f6fc957](https://github.com/genome-spy/genome-spy/commit/f6fc957ceed30bae139f83d44d4e534ef17586f2)) by @tuner

## [0.65.0](https://github.com/genome-spy/genome-spy/compare/v0.64.0...v0.65.0) (2026-01-14)

### Bug Fixes

- **app:** avoid identity selector for visibilities ([e3bbffe](https://github.com/genome-spy/genome-spy/commit/e3bbffe6009a899716ab3e04c574c7d72d1fb185)) by @tuner
- **app:** reset sample facet coords on render ([af2643a](https://github.com/genome-spy/genome-spy/commit/af2643a966e0fdedbacd2fb82791338e0b78c1b6)) by @tuner
- stabilize metadata titles and search init ([f4c0a8c](https://github.com/genome-spy/genome-spy/commit/f4c0a8c1687a4989a990996f103ee13c332162fd)) by @tuner

### Features

- **app:** enable "upload" of custom metadata ([#299](https://github.com/genome-spy/genome-spy/issues/299)) ([3089f97](https://github.com/genome-spy/genome-spy/commit/3089f97bea8ce100551b53ea46191baec6d9f3c2)) by @tuner
- **app:** highlight views when navigating view-visibility menu ([2a2c9b5](https://github.com/genome-spy/genome-spy/commit/2a2c9b516aba74f2277d25cd66fa18f671d7df30)) by @tuner

## [0.64.0](https://github.com/genome-spy/genome-spy/compare/v0.63.0...v0.64.0) (2025-11-27)

**Note:** Version bump only for package @genome-spy/app

## [0.63.0](https://github.com/genome-spy/genome-spy/compare/v0.62.2...v0.63.0) (2025-06-27)

### Features

- **app:** add ellipsis menu button and move stuff there ([f857f9b](https://github.com/genome-spy/genome-spy/commit/f857f9b5b20418279c8c1d3cf753716f90aeee9c)) by @tuner
- **app:** make about dialog fancier ([941ed2d](https://github.com/genome-spy/genome-spy/commit/941ed2d404d0f143f0e68bb84ef94efe3bb8472d)) by @tuner
- **app:** save as PNG button ([#287](https://github.com/genome-spy/genome-spy/issues/287)) ([b15c304](https://github.com/genome-spy/genome-spy/commit/b15c304c1ff3f5326153022be4d6fda10d41565f)) by @tuner

## [0.62.2](https://github.com/genome-spy/genome-spy/compare/v0.62.1...v0.62.2) (2025-06-25)

**Note:** Version bump only for package @genome-spy/app

## [0.62.1](https://github.com/genome-spy/genome-spy/compare/v0.62.0...v0.62.1) (2025-06-25)

**Note:** Version bump only for package @genome-spy/app

## [0.62.0](https://github.com/genome-spy/genome-spy/compare/v0.61.1...v0.62.0) (2025-06-25)

**Note:** Version bump only for package @genome-spy/app

## [0.61.1](https://github.com/genome-spy/genome-spy/compare/v0.61.0...v0.61.1) (2025-06-16)

**Note:** Version bump only for package @genome-spy/app

## [0.61.0](https://github.com/genome-spy/genome-spy/compare/v0.60.1...v0.61.0) (2025-06-16)

### Bug Fixes

- **app:** show each data field only once in the context menu ([8b88696](https://github.com/genome-spy/genome-spy/commit/8b88696af710376630de176dc3f68eed0c71ec7d)) by @tuner

## [0.60.1](https://github.com/genome-spy/genome-spy/compare/v0.60.0...v0.60.1) (2025-06-12)

**Note:** Version bump only for package @genome-spy/app

## [0.60.0](https://github.com/genome-spy/genome-spy/compare/v0.59.0...v0.60.0) (2025-06-12)

### Features

- **core:** interval selection ([#281](https://github.com/genome-spy/genome-spy/issues/281)) ([200d280](https://github.com/genome-spy/genome-spy/commit/200d280517f66f086d6440dc61ec243b346f60e9)) by @tuner

## [0.59.0](https://github.com/genome-spy/genome-spy/compare/v0.58.3...v0.59.0) (2025-02-13)

### Features

- **app:** hide hidden metadata attributes from tooltip ([da73108](https://github.com/genome-spy/genome-spy/commit/da731085dcff148ae0c80add5cd840268e53aafe)) by @tuner
- **app:** hierarchical metadata attributes ([#274](https://github.com/genome-spy/genome-spy/issues/274)) ([dc4c483](https://github.com/genome-spy/genome-spy/commit/dc4c48321e59b925f868eda5090f6ba54a04e25b)) by @tuner

## [0.58.3](https://github.com/genome-spy/genome-spy/compare/v0.58.2...v0.58.3) (2024-12-20)

### Bug Fixes

- **app:** change the changed css file name, round 2 ([7e9cfc7](https://github.com/genome-spy/genome-spy/commit/7e9cfc79b93ce90e4b57e8b0dcb9e9b2af79d8e9)) by @tuner

## [0.58.2](https://github.com/genome-spy/genome-spy/compare/v0.58.1...v0.58.2) (2024-12-20)

### Bug Fixes

- **app:** change the changed css file name ([caf4a4c](https://github.com/genome-spy/genome-spy/commit/caf4a4cb07fb25e0a71ab305811188f8a174ce0b)) by @tuner

## [0.58.1](https://github.com/genome-spy/genome-spy/compare/v0.58.0...v0.58.1) (2024-12-10)

**Note:** Version bump only for package @genome-spy/app

## [0.58.0](https://github.com/genome-spy/genome-spy/compare/v0.57.0...v0.58.0) (2024-12-07)

### Features

- **app:** highlight views in dataflow inspector ([b737634](https://github.com/genome-spy/genome-spy/commit/b7376341e3af37143fdb1be95ff03b3e5da27e54)) by @tuner

## [0.57.0](https://github.com/genome-spy/genome-spy/compare/v0.56.1...v0.57.0) (2024-11-28)

**Note:** Version bump only for package @genome-spy/app

## [0.56.1](https://github.com/genome-spy/genome-spy/compare/v0.56.0...v0.56.1) (2024-08-21)

**Note:** Version bump only for package @genome-spy/app

## [0.56.0](https://github.com/genome-spy/genome-spy/compare/v0.55.0...v0.56.0) (2024-08-20)

**Note:** Version bump only for package @genome-spy/app

## [0.55.0](https://github.com/genome-spy/genome-spy/compare/v0.54.0...v0.55.0) (2024-08-12)

### Features

- dataflow inspector ([#262](https://github.com/genome-spy/genome-spy/issues/262)) ([1d6a6bf](https://github.com/genome-spy/genome-spy/commit/1d6a6bf45732cb959fc644e78c50e3a9e0290051)) by @tuner

## [0.54.0](https://github.com/genome-spy/genome-spy/compare/v0.53.1...v0.54.0) (2024-08-06)

**Note:** Version bump only for package @genome-spy/app

## [0.53.1](https://github.com/genome-spy/genome-spy/compare/v0.53.0...v0.53.1) (2024-05-16)

**Note:** Version bump only for package @genome-spy/app

## [0.53.0](https://github.com/genome-spy/genome-spy/compare/v0.52.0...v0.53.0) (2024-05-16)

**Note:** Version bump only for package @genome-spy/app

## [0.52.0](https://github.com/genome-spy/genome-spy/compare/v0.51.0...v0.52.0) (2024-04-26)

### Bug Fixes

- **app:** actions were invoked twice when a focused OK button was activated using Enter key ([5609151](https://github.com/genome-spy/genome-spy/commit/56091516dab1612fc3e8e732fef695eec25f4cc1))
- **app:** paragraphs margins in bookmark descriptions ([42b30cf](https://github.com/genome-spy/genome-spy/commit/42b30cfbb7a708a72fa46cb9c07f922efb426a24))
- **app:** styling of the collapse button in bookmark tour ([817e434](https://github.com/genome-spy/genome-spy/commit/817e434585b12173db1807700124764d7ce36bd6))

### Features

- **core:** publish view `width` and `height` as parameters ([fa8a2bc](https://github.com/genome-spy/genome-spy/commit/fa8a2bc3f2a9cac1dc15b4591a87219be25fdce1))

## [0.51.0](https://github.com/genome-spy/genome-spy/compare/v0.50.2...v0.51.0) (2024-03-26)

### Bug Fixes

- **app:** don't show views with non-configurable visibility in the menu ([4dc6165](https://github.com/genome-spy/genome-spy/commit/4dc61656a4a282ede59d535db6c4d8faf67c9521))

### Features

- **app:** new action for creating custom groups based on categorical metadata attributes ([14c8640](https://github.com/genome-spy/genome-spy/commit/14c864097409a02e1a2e0581bdb271fd2d804481))

## [0.50.2](https://github.com/genome-spy/genome-spy/compare/v0.50.1...v0.50.2) (2024-03-22)

**Note:** Version bump only for package @genome-spy/app

## [0.50.1](https://github.com/genome-spy/genome-spy/compare/v0.50.0...v0.50.1) (2024-03-14)

**Note:** Version bump only for package @genome-spy/app

## [0.50.0](https://github.com/genome-spy/genome-spy/compare/v0.49.0...v0.50.0) (2024-03-08)

**Note:** Version bump only for package @genome-spy/app

## [0.49.0](https://github.com/genome-spy/genome-spy/compare/v0.48.2...v0.49.0) (2024-03-06)

### Features

- **core:** point selections and conditional encoding ([#245](https://github.com/genome-spy/genome-spy/issues/245)) ([864b070](https://github.com/genome-spy/genome-spy/commit/864b070baad0b386071dae33a8022674af119f91))

## [0.48.2](https://github.com/genome-spy/genome-spy/compare/v0.48.1...v0.48.2) (2024-02-22)

**Note:** Version bump only for package @genome-spy/app

## [0.48.1](https://github.com/genome-spy/genome-spy/compare/v0.48.0...v0.48.1) (2024-02-20)

**Note:** Version bump only for package @genome-spy/app

## [0.48.0](https://github.com/genome-spy/genome-spy/compare/v0.47.0...v0.48.0) (2024-02-20)

### Features

- **core:** add inertia to drag-to-pan interaction ([#240](https://github.com/genome-spy/genome-spy/issues/240)) ([8b00907](https://github.com/genome-spy/genome-spy/commit/8b00907ec3d970165f7808da00977a911fc6bb59))

## [0.47.0](https://github.com/genome-spy/genome-spy/compare/v0.46.1...v0.47.0) (2024-02-16)

### Bug Fixes

- **app:** don't activate search field using shortcut when focus is in another input field ([d5a72fc](https://github.com/genome-spy/genome-spy/commit/d5a72fcee64f1f3a422d36c3328abc2a449d0dee))

### Features

- **core:** add `powerPreference` to embed options ([f3af4a0](https://github.com/genome-spy/genome-spy/commit/f3af4a04c759eab992f362ab02644d94ed819da9))

### Performance Improvements

- **core:** improve picking (hover, click) performance ([a3a6889](https://github.com/genome-spy/genome-spy/commit/a3a68898c9aa79ab378b8ed666d4ec56d7477848))

## [0.46.1](https://github.com/genome-spy/genome-spy/compare/v0.46.0...v0.46.1) (2024-02-13)

### Bug Fixes

- **app:** `mergeFacets` transform correctly updates data-based domains ([7a3f5d5](https://github.com/genome-spy/genome-spy/commit/7a3f5d59f2bb2197f75a363b6ebc3a992b901b4e))
- **app:** `sampleCount` in `mergeFacets` had an incorrect value at certain circumstances ([d2ae3f0](https://github.com/genome-spy/genome-spy/commit/d2ae3f0eb1884adeafecc96c92bcc911739fbacf))

### Performance Improvements

- **app:** don't propagate twice in `mergeFacets` transform when the provenance state is navigated ([b09cdc9](https://github.com/genome-spy/genome-spy/commit/b09cdc9988fa4c9963c4a7a55ca9bddde156c204))

## [0.46.0](https://github.com/genome-spy/genome-spy/compare/v0.45.0...v0.46.0) (2024-02-12)

### Bug Fixes

- **app:** `aggregateSamples` without an extra layer ([413b32e](https://github.com/genome-spy/genome-spy/commit/413b32e8b61f6c7e243b42b48d8ad2f6647bba28)), closes [#233](https://github.com/genome-spy/genome-spy/issues/233)

### Features

- **core:** support params in filter and formula transforms ([11d9626](https://github.com/genome-spy/genome-spy/commit/11d9626d60dbe400ed4e280bedeff796759e223c))

## [0.45.0](https://github.com/genome-spy/genome-spy/compare/v0.44.0...v0.45.0) (2024-02-08)

### Bug Fixes

- **app:** show params in the view-settings menu only if there are bindings ([036fd40](https://github.com/genome-spy/genome-spy/commit/036fd40bbbf98b60e63bb9bc101cc60ba4e9af71))

### Features

- scoped parameters ([#235](https://github.com/genome-spy/genome-spy/issues/235)) ([975fe29](https://github.com/genome-spy/genome-spy/commit/975fe29a8dd3e868f63946fcd9bf4937faaa3176))

## [0.44.0](https://github.com/genome-spy/genome-spy/compare/v0.43.3...v0.44.0) (2024-01-30)

### Features

- **core:** allow scale ranges to be specified using parameters ([#228](https://github.com/genome-spy/genome-spy/issues/228)) ([caf3b68](https://github.com/genome-spy/genome-spy/commit/caf3b68c9a60d3670c9414158573405e7a0066d5))

## [0.43.3](https://github.com/genome-spy/genome-spy/compare/v0.43.2...v0.43.3) (2024-01-22)

### Bug Fixes

- **app:** always propagate `complete` in `mergeFacets` ([427cebe](https://github.com/genome-spy/genome-spy/commit/427cebe98f6858894a5a6f272fefebe5bbb60d00))

## [0.43.2](https://github.com/genome-spy/genome-spy/compare/v0.43.1...v0.43.2) (2024-01-19)

### Performance Improvements

- **core:** use callback, not iterator in `kWayMerge` ([361213a](https://github.com/genome-spy/genome-spy/commit/361213a3f84bfa048093baa5cb79f4a54b8ebfb4))

## [0.43.1](https://github.com/genome-spy/genome-spy/compare/v0.43.0...v0.43.1) (2024-01-18)

**Note:** Version bump only for package @genome-spy/app

## [0.43.0](https://github.com/genome-spy/genome-spy/compare/v0.42.2...v0.43.0) (2024-01-16)

**Note:** Version bump only for package @genome-spy/app

## [0.42.2](https://github.com/genome-spy/genome-spy/compare/v0.42.1...v0.42.2) (2024-01-12)

**Note:** Version bump only for package @genome-spy/app

## [0.42.1](https://github.com/genome-spy/genome-spy/compare/v0.42.0...v0.42.1) (2024-01-12)

**Note:** Version bump only for package @genome-spy/app

## [0.42.0](https://github.com/genome-spy/genome-spy/compare/v0.41.0...v0.42.0) (2024-01-11)

### Features

- **core:** visual indicator for lazy-loading status ([cb59657](https://github.com/genome-spy/genome-spy/commit/cb596574d1283f056625f73c4d30e715b84bc703)), closes [#157](https://github.com/genome-spy/genome-spy/issues/157)

## [0.41.0](https://github.com/genome-spy/genome-spy/compare/v0.40.0...v0.41.0) (2023-12-20)

### Features

- experimental param-driven mark properties ([#212](https://github.com/genome-spy/genome-spy/issues/212)) ([2a3bda5](https://github.com/genome-spy/genome-spy/commit/2a3bda539d073ed4c887f1b074486fc48deb3c88))

## [0.40.0](https://github.com/genome-spy/genome-spy/compare/v0.39.0...v0.40.0) (2023-12-18)

**Note:** Version bump only for package @genome-spy/app

## [0.39.0](https://github.com/genome-spy/genome-spy/compare/v0.38.0...v0.39.0) (2023-12-12)

**Note:** Version bump only for package @genome-spy/app

## [0.38.0](https://github.com/genome-spy/genome-spy/compare/v0.37.4...v0.38.0) (2023-11-24)

### Bug Fixes

- better error message when an app spec is loaded with core package ([193be81](https://github.com/genome-spy/genome-spy/commit/193be81f68e2b147cb1b314138d9048163d521a4)), closes [#171](https://github.com/genome-spy/genome-spy/issues/171)

## [0.37.4](https://github.com/genome-spy/genome-spy/compare/v0.37.3...v0.37.4) (2023-11-07)

**Note:** Version bump only for package @genome-spy/app

## [0.37.3](https://github.com/genome-spy/genome-spy/compare/v0.37.2...v0.37.3) (2023-11-07)

**Note:** Version bump only for package @genome-spy/app

## [0.37.2](https://github.com/genome-spy/genome-spy/compare/v0.37.1...v0.37.2) (2023-09-29)

**Note:** Version bump only for package @genome-spy/app

## [0.37.1](https://github.com/genome-spy/genome-spy/compare/v0.37.0...v0.37.1) (2023-09-28)

**Note:** Version bump only for package @genome-spy/app

## [0.37.0](https://github.com/genome-spy/genome-spy/compare/v0.36.1...v0.37.0) (2023-09-28)

**Note:** Version bump only for package @genome-spy/app

## [0.36.1](https://github.com/genome-spy/genome-spy/compare/v0.36.0...v0.36.1) (2023-08-28)

**Note:** Version bump only for package @genome-spy/app

## [0.36.0](https://github.com/genome-spy/genome-spy/compare/v0.35.0...v0.36.0) (2023-08-18)

**Note:** Version bump only for package @genome-spy/app

## [0.35.0](https://github.com/genome-spy/genome-spy/compare/v0.34.0...v0.35.0) (2023-08-16)

### Features

- gff3 with tabix ([#177](https://github.com/genome-spy/genome-spy/issues/177)) ([6e69ce9](https://github.com/genome-spy/genome-spy/commit/6e69ce9646f4629de219d04b32339750af822597))

## [0.34.0](https://github.com/genome-spy/genome-spy/compare/v0.33.0...v0.34.0) (2023-06-16)

### Bug Fixes

- **app:** closeup view wasn't focused correctly when opened through context menu ([b37fb27](https://github.com/genome-spy/genome-spy/commit/b37fb27736953be380cdf5bc5824710033a1fe53))
- **app:** handle explicit child view width in `SampleView` ([fb580e5](https://github.com/genome-spy/genome-spy/commit/fb580e5a179f0794e8712f6b61181e4211e48ea0))
- **app:** problem with Redux state when samples are extracted from data ([d48e3ed](https://github.com/genome-spy/genome-spy/commit/d48e3ed405ed9945840a9c8d8e85ad06745b186a))

### Features

- **app:** allow sorting, filtering non-genomic data ([d7bb194](https://github.com/genome-spy/genome-spy/commit/d7bb194de3ce95c212ec6f19d4c975bb9374f5ea))

## [0.33.0](https://github.com/genome-spy/genome-spy/compare/v0.32.2...v0.33.0) (2023-06-07)

### Bug Fixes

- **app:** add a sensible error msg to `mergeFacets` ([c49b47f](https://github.com/genome-spy/genome-spy/commit/c49b47fb3db5099b7deaa29934593ce59d2f6d9a))
- **app:** handling of paddings in `SampleView` ([b3b2eba](https://github.com/genome-spy/genome-spy/commit/b3b2eba0f02c4d9dc6cf49889e86125e672d8e18))
- **app:** state problem in MergeFacets transform ([d58092c](https://github.com/genome-spy/genome-spy/commit/d58092c8695290ebd0142e3e64912aaf001dc5c9))

### Features

- **app:** support axes, grid lines, and view background in SampleView ([e68cf4b](https://github.com/genome-spy/genome-spy/commit/e68cf4be801948f0931274782c435e5a92b58d72))

## [0.32.2](https://github.com/genome-spy/genome-spy/compare/v0.32.1...v0.32.2) (2023-05-24)

**Note:** Version bump only for package @genome-spy/app

## [0.32.1](https://github.com/genome-spy/genome-spy/compare/v0.32.0...v0.32.1) (2023-05-23)

### Bug Fixes

- **app:** hide children of invisible views in the menu ([f28129d](https://github.com/genome-spy/genome-spy/commit/f28129d789751d545927f3049995ceef2103986c))

## [0.32.0](https://github.com/genome-spy/genome-spy/compare/v0.31.2...v0.32.0) (2023-05-22)

**Note:** Version bump only for package @genome-spy/app

## [0.31.2](https://github.com/genome-spy/genome-spy/compare/v0.31.1...v0.31.2) (2023-05-09)

**Note:** Version bump only for package @genome-spy/app

## [0.31.1](https://github.com/genome-spy/genome-spy/compare/v0.31.0...v0.31.1) (2023-05-09)

**Note:** Version bump only for package @genome-spy/app

## [0.31.0](https://github.com/genome-spy/genome-spy/compare/v0.30.3...v0.31.0) (2023-05-09)

**Note:** Version bump only for package @genome-spy/app

## [0.30.3](https://github.com/genome-spy/genome-spy/compare/v0.30.2...v0.30.3) (2023-05-03)

**Note:** Version bump only for package @genome-spy/app

## [0.30.2](https://github.com/genome-spy/genome-spy/compare/v0.30.1...v0.30.2) (2023-04-28)

**Note:** Version bump only for package @genome-spy/app

## [0.30.1](https://github.com/genome-spy/genome-spy/compare/v0.30.0...v0.30.1) (2023-04-28)

**Note:** Version bump only for package @genome-spy/app

## [0.30.0](https://github.com/genome-spy/genome-spy/compare/v0.29.0...v0.30.0) (2023-04-21)

### Bug Fixes

- **app:** search field was broken when sample faceting was not used ([ec31702](https://github.com/genome-spy/genome-spy/commit/ec31702ce3a55d7343ec7628563d44ed55ef5c31))

### Features

- **app:** add advanced filter for sample names ([2fa3a1b](https://github.com/genome-spy/genome-spy/commit/2fa3a1b2af8f7e8e11984072e4e28c25208d99a9))

### Performance Improvements

- **app:** disable mergeFacets when the attached view is hidden ([c1eb057](https://github.com/genome-spy/genome-spy/commit/c1eb057dc0838a4e8b7e4ec1729b77918c7940de)), closes [#107](https://github.com/genome-spy/genome-spy/issues/107)

## [0.29.0](https://github.com/genome-spy/genome-spy/compare/v0.28.5...v0.29.0) (2023-03-24)

### Bug Fixes

- **app:** apply padding to SampleView when it's at root ([9f0f38c](https://github.com/genome-spy/genome-spy/commit/9f0f38c480399b32727f2e5e643f6b324c53cca9))
- **app:** render view background in sample facets ([2c78625](https://github.com/genome-spy/genome-spy/commit/2c7862593ba4ab27bbe991790c7972758f6c37ef))

### Features

- **app:** make sample and attribute labels configurable ([8ac82db](https://github.com/genome-spy/genome-spy/commit/8ac82dba87b322a2d2688f9f53a065f193feabe9))

## [0.28.5](https://github.com/genome-spy/genome-spy/compare/v0.28.4...v0.28.5) (2023-03-16)

### Bug Fixes

- **app:** update the link in the help button ([6a25d4e](https://github.com/genome-spy/genome-spy/commit/6a25d4e5c361e6dd334dd2dd854037cb7b87e832))

## [0.28.4](https://github.com/genome-spy/genome-spy/compare/v0.28.3...v0.28.4) (2023-03-09)

**Note:** Version bump only for package @genome-spy/app

## [0.28.3](https://github.com/genome-spy/genome-spy/compare/v0.28.2...v0.28.3) (2023-03-09)

**Note:** Version bump only for package @genome-spy/app

## [0.28.2](https://github.com/genome-spy/genome-spy/compare/v0.28.1...v0.28.2) (2023-03-09)

**Note:** Version bump only for package @genome-spy/app

## [0.28.1](https://github.com/genome-spy/genome-spy/compare/v0.28.0...v0.28.1) (2023-03-07)

**Note:** Version bump only for package @genome-spy/app

## [0.28.0](https://github.com/genome-spy/genome-spy/compare/v0.27.1...v0.28.0) (2023-03-07)

### Features

- **app:** show filter-by-attribute examples in search help ([7c42c8e](https://github.com/genome-spy/genome-spy/commit/7c42c8e636b46e1bdbb649d674b944efeadea754)), closes [#126](https://github.com/genome-spy/genome-spy/issues/126)

## [0.27.1](https://github.com/genome-spy/genome-spy/compare/v0.27.0...v0.27.1) (2022-11-04)

### Bug Fixes

- **app:** an exact search match wasn't clickable in advanced filter dialog ([88d81e3](https://github.com/genome-spy/genome-spy/commit/88d81e33aed2271fcd2142268f4c3be05ab34e52))
- **app:** show GenomeSpy version in toolbar ([140b703](https://github.com/genome-spy/genome-spy/commit/140b703a208dc66d19ea875ba79e9718f144e3da))

## [0.27.0](https://github.com/genome-spy/genome-spy/compare/v0.26.1...v0.27.0) (2022-11-03)

### Features

- **app:** add "remove group" action ([#135](https://github.com/genome-spy/genome-spy/issues/135)) ([4f9269e](https://github.com/genome-spy/genome-spy/commit/4f9269e37f286059878bb2cd27a95d2536a42c30))
- **app:** add search field to categorical advanced filter ([6acfc89](https://github.com/genome-spy/genome-spy/commit/6acfc896051788c20c970e83e2ea9057648cb544)), closes [#136](https://github.com/genome-spy/genome-spy/issues/136)
- **app:** show group sizes in "group by thresholds" dialog ([14d4a69](https://github.com/genome-spy/genome-spy/commit/14d4a691da14bff5c13341c12ab9d2ab20da1a31))

## [0.26.1](https://github.com/genome-spy/genome-spy/compare/v0.26.0...v0.26.1) (2022-10-24)

### Bug Fixes

- **app:** histogram thresholds were broken after minification ([b67077f](https://github.com/genome-spy/genome-spy/commit/b67077f5152cd7c4aaa9a18e49482d548d744003))

## [0.26.0](https://github.com/genome-spy/genome-spy/compare/v0.25.1...v0.26.0) (2022-10-24)

### Features

- **app:** add histogram to advanced filtering and grouping ([#134](https://github.com/genome-spy/genome-spy/issues/134)) ([fb9ae38](https://github.com/genome-spy/genome-spy/commit/fb9ae38e38e9c6c11439f3f946ad745e88ab7389))

## [0.25.1](https://github.com/genome-spy/genome-spy/compare/v0.25.0...v0.25.1) (2022-10-13)

**Note:** Version bump only for package @genome-spy/app

## [0.25.0](https://github.com/genome-spy/genome-spy/compare/v0.24.2...v0.25.0) (2022-10-12)

### Features

- **app:** activate closeup (peeking) from context menu ([9591960](https://github.com/genome-spy/genome-spy/commit/9591960302643e1505bd804f2a75e8433d47c14b)), closes [#129](https://github.com/genome-spy/genome-spy/issues/129)
- **app:** round the left corners of group labels ([3efbc51](https://github.com/genome-spy/genome-spy/commit/3efbc518e90c4f55f33a504266f9667a1db3a7db))

## [0.24.2](https://github.com/genome-spy/genome-spy/compare/v0.24.1...v0.24.2) (2022-10-04)

**Note:** Version bump only for package @genome-spy/app

## [0.24.1](https://github.com/genome-spy/genome-spy/compare/v0.24.0...v0.24.1) (2022-09-07)

**Note:** Version bump only for package @genome-spy/app

## [0.24.0](https://github.com/genome-spy/genome-spy/compare/v0.23.0...v0.24.0) (2022-09-07)

### Bug Fixes

- **app:** order ordinal groups correctly ([344b761](https://github.com/genome-spy/genome-spy/commit/344b7616bcfb2822de831344e0a428accd74c8f2)), closes [#114](https://github.com/genome-spy/genome-spy/issues/114)

### Features

- **app:** add "Retain first n categories of xxx" action ([4debaf7](https://github.com/genome-spy/genome-spy/commit/4debaf719b2fbc41fa74dbdb215645041fb2c477)), closes [#108](https://github.com/genome-spy/genome-spy/issues/108)
- **app:** add "retain group-wise matched samples" action ([1d1aeb4](https://github.com/genome-spy/genome-spy/commit/1d1aeb4b5dd12ac4ddc37f1c17499b116bb87b50)), closes [#113](https://github.com/genome-spy/genome-spy/issues/113)

## [0.23.0](https://github.com/genome-spy/genome-spy/compare/v0.22.1...v0.23.0) (2022-08-09)

### Bug Fixes

- **app:** improve link color in dialogs ([31d3aa8](https://github.com/genome-spy/genome-spy/commit/31d3aa8f941f3ea1a7914723facae1df160b2629))

### Features

- **app:** reset the state when bookmark tour ends ([8c1f00b](https://github.com/genome-spy/genome-spy/commit/8c1f00bafd34565cbc9af8b7120e0d9d3357b027))

## [0.22.1](https://github.com/genome-spy/genome-spy/compare/v0.22.0...v0.22.1) (2022-06-01)

**Note:** Version bump only for package @genome-spy/app

## [0.22.0](https://github.com/genome-spy/genome-spy/compare/v0.21.0...v0.22.0) (2022-05-31)

### Bug Fixes

- **app:** keyboard shortcuts during a bookmark tour ([33bcfaa](https://github.com/genome-spy/genome-spy/commit/33bcfaa2bcda7e14bdf2327f4cbcd3ff5347a9e1))
- **app:** prevent warning when pressing esc in a dialog ([7b835ae](https://github.com/genome-spy/genome-spy/commit/7b835aee6118dc4c3f57d5c6be154e0f1c12c955))

### Features

- **app:** short urls to server-side bookmarks ([110a237](https://github.com/genome-spy/genome-spy/commit/110a2376d76527ad4d2d02d76a9b6fc8343fb822))
- **app:** use a unique view name to identify an attribute (really!) ([185c110](https://github.com/genome-spy/genome-spy/commit/185c110c04887516c5d2a7da7b00f2c6be4f3414))

## [0.21.0](https://github.com/genome-spy/genome-spy/compare/v0.20.0...v0.21.0) (2022-05-24)

### Features

- use a unique view name to identify an attribute ([6721b9e](https://github.com/genome-spy/genome-spy/commit/6721b9e8113974abb42491a390469f00d480e33e))

## [0.20.0](https://github.com/genome-spy/genome-spy/compare/v0.19.1...v0.20.0) (2022-05-11)

### Bug Fixes

- **app:** adjust attributes' offset to make rects crispier ([e2e178d](https://github.com/genome-spy/genome-spy/commit/e2e178dca2f11f4969becc1b58396e43f2eb36c6))
- **app:** context menu didn't appear ([dadd57c](https://github.com/genome-spy/genome-spy/commit/dadd57c4f4059fe53ba51e69d3a9f447a104baa5))
- **app:** padding issue ([847bb8d](https://github.com/genome-spy/genome-spy/commit/847bb8def3a4b0800774571ee19946307a1554b1)), closes [#97](https://github.com/genome-spy/genome-spy/issues/97)

### Features

- **core:** view titles ([#101](https://github.com/genome-spy/genome-spy/issues/101)) ([b14bd85](https://github.com/genome-spy/genome-spy/commit/b14bd85aa487619cf3b42f1e364a803ef65a8921))

## [0.19.1](https://github.com/genome-spy/genome-spy/compare/v0.19.0...v0.19.1) (2022-04-11)

**Note:** Version bump only for package @genome-spy/app

## [0.19.0](https://github.com/genome-spy/genome-spy/compare/v0.18.1...v0.19.0) (2022-03-28)

### Features

- **app:** accept single chromosomes and single-base coords in the search field. Closes [#85](https://github.com/genome-spy/genome-spy/issues/85) ([eef5a44](https://github.com/genome-spy/genome-spy/commit/eef5a44334804bc5991dd5b74e4e22376a1915a2))
- **app:** advanced filter with "value at locus" ([eebb0e0](https://github.com/genome-spy/genome-spy/commit/eebb0e0953eedde22e3827ab76a42bab42fc0fb5))
- **app:** allow transforms in `aggregateSamples` ([8aed769](https://github.com/genome-spy/genome-spy/commit/8aed76923c840e69fc0798cdeb9acc56e983eef6))
- **app:** group samples by threshold on attribute ([dd9e5cf](https://github.com/genome-spy/genome-spy/commit/dd9e5cf5394d9733c50741369f226dec348be591))

## [0.18.1](https://github.com/genome-spy/genome-spy/compare/v0.18.0...v0.18.1) (2022-02-10)

**Note:** Version bump only for package @genome-spy/app

## [0.18.0](https://github.com/genome-spy/genome-spy/compare/v0.17.1...v0.18.0) (2022-02-10)

### Bug Fixes

- **app:** hide fullscreen button on unsupported browsers ([e2f2c2a](https://github.com/genome-spy/genome-spy/commit/e2f2c2a0ed81b3b9d5eb9df77b78b0b82b15b2d6))
- **app:** make font and icon sizes consistent across browsers ([fb1f3d1](https://github.com/genome-spy/genome-spy/commit/fb1f3d1ec23b290ce8a00d394e0aeb9583f954f4))
- **app:** make spacing of buttons consistent in modal dialogs ([b780c0a](https://github.com/genome-spy/genome-spy/commit/b780c0ae7a991f46506399d7c53e9f6af6722682))
- **app:** relative URLs in bookmark notes now use spec's path as baseUrl ([4ccb433](https://github.com/genome-spy/genome-spy/commit/4ccb433d3663d189fa2bc29a1b7ee28e63925597))

### Features

- **playground:** validate spec using JSON schema ([#87](https://github.com/genome-spy/genome-spy/issues/87)) ([d6fc84c](https://github.com/genome-spy/genome-spy/commit/d6fc84c7c090931c96b8e571701249090a03f49e))

## [0.17.1](https://github.com/tuner/genome-spy/compare/v0.17.0...v0.17.1) (2022-01-21)

### Bug Fixes

- **app:** bad usability of "Share bookmark" dialog ([325994c](https://github.com/tuner/genome-spy/commit/325994c05ade17f479b677403078d748ff8a1a12))

## [0.17.0](https://github.com/tuner/genome-spy/compare/v0.16.0...v0.17.0) (2022-01-21)

### Bug Fixes

- **app:** don't suppress tooltips when using a "tour" modal ([7533e27](https://github.com/tuner/genome-spy/commit/7533e27a1b71baaaace21263057552020fa6ced4))
- **app:** open links in markdown in new tab ([46c0f83](https://github.com/tuner/genome-spy/commit/46c0f833fc785bd8aebbf7ea9f40cef7e0e77403))

### Features

- **app:** multilevel context menu ([#70](https://github.com/tuner/genome-spy/issues/70)) ([b2212ac](https://github.com/tuner/genome-spy/commit/b2212ac450fa751387aaad37532f9ec3f3564be4))
- **app:** remote bookmarks and bookmark tour ([#71](https://github.com/tuner/genome-spy/issues/71)) ([54211aa](https://github.com/tuner/genome-spy/commit/54211aa09aecf0dda1205b20df1d00cc87c8254f))

## [0.16.0](https://github.com/tuner/genome-spy/compare/v0.15.0...v0.16.0) (2021-12-20)

**Note:** Version bump only for package @genome-spy/app

## [0.15.0](https://github.com/tuner/genome-spy/compare/v0.14.2...v0.15.0) (2021-11-25)

**Note:** Version bump only for package @genome-spy/app

## [0.14.2](https://github.com/tuner/genome-spy/compare/v0.14.1...v0.14.2) (2021-11-24)

**Note:** Version bump only for package @genome-spy/app

## [0.14.1](https://github.com/tuner/genome-spy/compare/v0.14.0...v0.14.1) (2021-11-23)

**Note:** Version bump only for package @genome-spy/app

## [0.14.0](https://github.com/tuner/genome-spy/compare/v0.13.0...v0.14.0) (2021-11-23)

### Features

- split GenomeSpy "core" and "app" into separate, scoped npm packages ([#62](https://github.com/tuner/genome-spy/issues/62)) ([f3efe78](https://github.com/tuner/genome-spy/commit/f3efe783961a416d8b12b96d563a963b87829dfa))
