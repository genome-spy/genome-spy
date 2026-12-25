# Migrate GenomeSpy to FigWig JS 0.5 and 0.6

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

Completed in `b8cf1bd74`.

## 2. Add optional fixed-resolution view summaries

Implemented with FigWig JS 0.6.0 in both workspaces.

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
  independent of visible tracks. Return the finest width and summary source to
  the planner. Close on failed open and on disposal. An empty level list retains
  existing planning. Surface explicit sidecar I/O or corruption errors. Eager
  discovery means even an initially exact view with an index configured needs
  its header.
- **Resolution policy:** preserve the existing grid and let the reader aggregate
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

Completed in `816baa82f`. See the [experiment journal](journal.md) for the final
review and tradeoffs.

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
- Python Figwig 0.4.0 generated matching indexes from scratch copies of the
  subset, H3K27ac and full chromatin files. Use `figwig view-index file.fw` to
  reproduce. The older writer is compatible. The finest view widths were 4,096
  bp for the development recipe and 1,024 bp for chromatin.

Run from the repository root before and after the dependency change.

```sh
d=private/genomespy-dataset-recipes/recipes/encode-mouse-fetal-development-mm10/output/figwig
node scripts/validateFigwigExperiment.mjs "$d/h3k27ac.fw" "$d/numeric-reference.json"
```

Versions 0.4.0, 0.5.0 and 0.6.0 all passed 81 raw cases across four chromosomes
and 24 tracks with 57,720 finite values (7,276 zeros), 4,992 missing values and
zero maximum absolute error.

## Integration results

- Source tests cover worker reads, fixed intermediate widths, cache reuse, exact
  mode, the early summary threshold, index replacement during prefetch and
  failed opens. Real filehandle checks confirmed that a mismatched index
  returned no levels, a missing index failed and both handles closed.
  Unsupported required widths rejected without fetching raw chunks.
- Compared raw and indexed means around the development recipe's retained edge
  and at the chromosome tail from 4,096 to 65,536 bp across all tracks. Missing
  bins agreed and maximum absolute error was 0.00145 or less. Five selected
  chromatin tracks around chr1 162 Mb and the tail also agreed on missingness
  from 1,024 through 16,384 bp, with error below 0.020. These are observations
  on these regions, not precision guarantees.
- Chromium loaded 180,224 valid rows from 256 chromatin tracks. Filtering to 32
  and restoring all tracks kept signal IDs in sync without further index
  requests. Both development runs passed the cold and warm bookmark tour,
  including the 24-sample brush check and a pan after filtering.

Run `node scripts/benchmarkFigwigApp.mjs figwig` against the App dev server. Set
`FIGWIG_INDEX_URL` to an absolute HTTP URL for the indexed run and
`FIGWIG_OUTPUT` to separate report directories. One local comparison on the
24-track overview at 16,384 bp per bin gave the following results.

| Source     | Requests | Signal bytes | Initial rows | Time to first publication |
| ---------- | -------: | -----------: | -----------: | ------------------------: |
| Embedded   |       28 |      156,762 |       16,920 |                  4,775 ms |
| View index |       13 |      237,471 |       14,664 |                  4,698 ms |

Neither overview decoded raw chunks. The index reduced requests but increased
bytes. Row counts include padding and depend on missingness and prefetch timing.
At the 256 bp detail bookmark both readers queried raw data. One localhost run
per configuration cannot establish a latency improvement.
