# Migrate GenomeSpy to FigWig JS 0.5

Ship the reader upgrade independently of optional view indexes. Existing specs
should produce the same rows, metadata, brush results and network requests for
sidecars (none). Then let authors opt into missing-aware display summaries with
an explicit `indexUrl`. The two milestones can land separately.

## 1. Upgrade the reader and preserve existing behavior

Implemented with one shared 0.5.0 dependency. The 24-track reference check
matched the 0.4.0 baseline exactly across all 81 cases. The cache regression
test revisits the same coordinates on two chromosomes with different scores.
Chromium loaded 16,920 valid signal rows with all 24 tracks and metadata IDs in
reference order. Restart any running Vite server after the upgrade to avoid
serving the cached 0.4 reader.

The
[0.5.0 release notes](https://github.com/genome-spy/figwig-js/blob/v0.5.0/CHANGELOG.md)
include a breaking change beyond the original view-index proposal. Every
multi-region input and bin result now uses `refName`. Missing a conversion can
break a query or make different chromosomes share a cache key.

- Update `@genome-spy/figwig` to `^0.5.0` in Core and App and refresh the root
  lockfile together. Verify one resolved reader. Keep Core's dynamic import and
  App's existing lazy metadata adapter. Check browser builds for Node
  dependencies now that the reader accepts local paths.
- In [FigWigSource](../../packages/core/src/data/sources/lazy/figWigSource.js),
  use `refName` in region construction and prefetch distance calculations. Carry
  the same shape through worker messages, the
  [bin cache](../../packages/core/src/data/sources/lazy/figWigBinCache.js) and
  [window packing](../../packages/core/src/data/sources/lazy/figWigWindow.js).
  Keep `header.chromosomes`, output `chrom`, and track name based `sampleId`.
  Keep `getBinsMulti()` and explicit mean and missing policies. The new
  automatic feature resolution would invalidate the planned block grid.
- Update the FigWig source test double and assertions. Exercise identical
  coordinates on two chromosomes with distinct scores, including a cached
  revisit. Cover uncached reads and a worker round trip. Check that real
  filehandles and test doubles support read, stat and close.
- Change the query windows in `scripts/benchmarkFigwigGroups.mjs`. In
  `scripts/validateFigwigExperiment.mjs`, map each reference case to
  `{ refName: chromosome, start, end }` at the reader boundary. Preserve the
  Python reference format and the App benchmark's brush coordinates.
- Run the numerical check below, the existing FigWig source and App metadata
  adapter suites with Vitest's agent reporter, both workspace TypeScript checks,
  Core's minimal bundle check and App's lazy FigWig build check. Verify metadata
  ordering and identity for a spec using the same file for signals and sample
  attributes. No spec migration is needed. Assess the dependency update for
  release notes separately from the new option.

Tentative commit `chore: migrate Core and App to FigWig JS 0.5`.

## 2. Add optional fixed-resolution view summaries

Follow the
[released bin API](https://github.com/genome-spy/figwig-js/blob/v0.6.0/README.md#fixed-resolution-view-bins).
Core owns the viewport, track selection, block grid, prefetch and publication.
The reader owns both filehandles, header validation, page caching and numeric
decoding. Keep the existing worker and columnar block contracts. App metadata
only needs the main file. Removing the option should leave milestone 1 intact.

- Add `indexUrl?: IndexUrlSourceRef` to `FigWigData` in
  [data.d.ts](../../packages/core/src/spec/data.d.ts). Follow Tabix's
  `descriptorKeys` pattern and existing URL resolution for relative paths,
  expressions and templates. Pass the resolved URL as `fwiUrl` only when
  supplied. Never guess a filename. Changing either URL replaces the handle and
  invalidates published and prefetched data.
- Discover `getViewLevels()` once per configured handle alongside the header,
  independent of visible tracks. Return plain native widths to the source. Close
  on failed open and on disposal. An empty level list retains existing planning.
  Surface explicit sidecar I/O or corruption errors. Eager discovery means even
  an initially exact view with an index configured needs its header.
- **Preferred policy:** preserve the existing grid and let the reader aggregate
  native bins as proposed in
  [figwig-js #13](https://github.com/genome-spy/figwig-js/issues/13). In fast
  mode with a usable index, request view summaries at compatible widths and use
  raw means below the finest level, subject to the early summary threshold. Keep
  the existing policy without an index. Exact mode always computes raw means.
  Plan once for all track subsets, align summary reads at chromosome origin and
  allow a partial last bin only at the file chromosome end. Clip published rows
  to the requested window.
- Carry one source choice through planning, reuse checks, window requests, cache
  keys and background fills. Derive published `useSummaries` from it. Use the
  same options for cached and uncached reads.

| Source   | Missing policy | Required summaries | Reader option           |
| -------- | -------------- | ------------------ | ----------------------- |
| Raw      | omit           | false              | default                 |
| Embedded | zero           | true               | default                 |
| View     | omit           | true               | `summarySource: "view"` |

View means use approximate sums and exact valid counts. A wholly missing view
bin drops out under the existing finite-score filter. Embedded summaries still
count NaNs as zero. Document how this affects zooming and brush statistics in
[the source guide](../../docs/grammar/data/lazy/figwig.md), including a relative
URL example. Update schema coverage and add a Core changeset.

**Upstream support is available.**
[FigWig JS 0.6.0](https://github.com/genome-spy/figwig-js/blob/v0.6.0/CHANGELOG.md)
implements #13 in [PR #14](https://github.com/genome-spy/figwig-js/pull/14).
Upgrade both workspaces and the lockfile together for this milestone. The reader
chooses the coarsest native width that divides the requested width and combines
sums and valid counts. Verify mixed coverage at 2,048, 4,096 and 8,192 bp
between the 1,024 and 16,384 bp levels. Check that zooming keeps the same
missing policy and exact mode never requests view summaries. Defer envelope
fields. Retain only scores in GenomeSpy's cache and account for the reader's
temporary extrema arrays when measuring large selections.

Tentative commit `feat(core): support optional FigWig view indexes`.

## Local verification material

Use the ignored recipes under `private/genomespy-dataset-recipes/recipes/`. Keep
private inputs, generated indexes and reports outside tracked files. CI should
use existing test doubles and small redistributable fixtures.

- **encode-mouse-fetal-development-mm10** has `scripts/prepare_figwig.py`,
  `scripts/validate_figwig.py`, paired BigWig and FigWig specs, and
  `output/figwig/` with a two-track subset, a 24-track H3K27ac file and
  group-size variants (1, 4, 8 and 24). Use the subset for the first index and
  the default file for the numerical baseline and Ascl1 navigation.
- **encode-mouse-fetal-chromatin-mm10** has a 64-track pilot in
  `work/pilot/chromatin.fw` around chr1 161–166 Mb and 256 tracks in
  `output/chromatin.fw` (4.9 GiB). Use `specs/spec-figwig.json` and
  `specs/spec-figwig-exact.json` for realistic selection and metadata tests. The
  embedded regional summary index is distinct from an external .fwi.
- No .fwi files were found. All four inspected headers use position order and
  16,384-base tiles. For milestone 2, use Python Figwig 0.4.0's
  `figwig view-index` on a scratch copy of the subset first. Confirm the
  generated pair opens and reports levels before indexing larger files. Keep
  accepted recipe outputs intact. The older writer's compatibility with sidecar
  generation still needs verification.

Run from the repository root before and after the dependency change.

```sh
d=private/genomespy-dataset-recipes/recipes/encode-mouse-fetal-development-mm10/output/figwig
node scripts/validateFigwigExperiment.mjs "$d/h3k27ac.fw" "$d/numeric-reference.json"
```

The installed 0.4.0 reader passed 81 cases across four chromosomes and 24 tracks
with 57,720 finite values (7,276 zeros), 4,992 missing values and zero maximum
absolute error. Require the same exact-mode results on 0.5.0. Test approximate
view means separately against valid-base-weighted reference values, including
partial coverage, all NaNs, unwritten zeros and a short tail.

## Integration acceptance

- Exercise a local and worker-backed source across native and non-native widths,
  the early summary threshold, and an exact-mode switch. Verify actual bin
  widths, summary flags, track order and clipped rows. Required view queries
  must fail without raw fallback. Check absent, stale and broken sidecars.
- In the App, filter and restore visible samples, pan across blocks and back,
  then replace the index during prefetch. Verify reuse for unchanged tracks, no
  stale publication and correct brush results. Check both filehandles close.
- Compare cold load, repeated pan and zoom with and without the sidecar using
  the same viewport and tracks. First update `scripts/benchmarkFigwigApp.mjs` to
  use `getDataReadout()` and the current window reader boundary. Its
  instrumentation assumes a collector and a reader on each handle. Count .fwi
  requests as well as .fw and distinguish returned sources. Record bytes,
  requests, latency and row counts. Separate changes in numeric meaning from
  timing comparisons. Use the existing embedded summaries as the baseline and
  report which zooms actually benefit.
