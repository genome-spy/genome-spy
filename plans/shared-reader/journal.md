# Shared reader evaluation

The [plan](shared-reader-plan.md) follows the exploratory work for
[#783](https://github.com/genome-spy/genome-spy/issues/783) against
`20cc873f91891ff4519defa0daa3b5bac33c4419`. The first three sections cover
disposable prototypes. See
[implementation and review](#implementation-and-review) for the branch results.

## Which implementation to carry forward

Keeping Vega registration while sharing delimited parsing saved 12 production JS
lines and 157 gzip bytes in the Core UMD build. A replacement with its own
override registry added 20 ingestion lines and still needed host-only handling.
The built-in-only experiment removed 16 net ingestion lines across the affected
runtime files, counting production JS without tests, comments or declarations.
Core UMD shrank by 2,853 gzip bytes. Removing TopoJSON alone saved 1,406 bytes.
No tracked consumer of TopoJSON surfaced. An independent App bookmark change
added 13 lines, saved 613 App gzip bytes and narrowed accepted URL schemes.

The removal target now includes bookmarks and tests. The baseline lockfile
resolves `vega-loader` 5.1.3 for Core and 4.5.4 for Playground. App imports the
hoisted package without declaring it. No third-party dependency requires either
version. Migrate bookmarks first, then remove both versions once the shared
decoder and standalone test expectations are in place.

The built-in prototype passed 25 differential fixtures and 530 focused tests.
Header-only CSV, TSV and DSV took one D3 pass. Empty named arrays retained
deferred validation. Removing source-only URL worker placement lost the file URL
and declared Parquet fields in inspector snapshots. Restoring that shortcut
fixed the regression. Browser host and worker reads agreed on custom delimiters,
UTC dates, headerless TSV and attached samples. Playground upload UI, final
dependency cleanup and direct publication of attached and inline columns remain
unverified. The prototype still constructed rows for those paths.

## Controlling for input history

The original Node comparison measured 11.93 vs 12.55 ms for direct columns. Only
the prototype column loop had processed two short rows during correctness
checks. Both readers use `row[indices[i]] ?? ""`. V8 tracing showed a bounds
deoptimization in both loops. Padding the short rows with trailing commas or
exposing both parsers to them removed the apparent 5.2% penalty.

For the ordinary CSV generate 50,000 rows with zero-based index `i` and fields
`i`, `"id" + i % 103`, `(i % 997) / 10`, `i % 2 === 0`, `i % 5` and
`i % 7 ? i : ""`. Use automatic parsing, compare all values and column types,
then time the two direct readers in alternating order. Run each scenario in a
fresh process or page. On Apple M5, Node 26.8.1 with identical prior CSV/TSV
fixtures, four warmups and explicit GC before each of 50 pairs gave median times
of 12.54 and 12.48 ms. Without forced GC the direction varied.

In Chromium 156, ten warmups and 50 pairs gave 7.90 ms for both readers on
ordinary input and 8.80 ms each after both had read `a,b,c\n1,2,3\nX,4` twice.
Giving just one reader the short input moved the penalty to that reader. The 41%
reduction measured separately for producing row objects excludes repacking and
says little about direct URL loading. Embed startup changed direction when page
creation order reversed. Compare both orders and report Core, Core worker and
App startup separately from parsing.

## Wide cohort

Use the
[300-patient RegexFold workload](https://github.com/genome-spy/genome-spy/blob/25e0d53f1a9c9596eff9ecc9606d3e238b4b9996/plans/columnar-consistency/columnar-consistency-plan.md#patient-cohort-checks)
with 900 samples, 300 variants per patient, 10% filtering and either 0 or 80
extra fields. Check all 243,000 ordered records, 900 facets, 30 explicit nulls
and 16,200 missing AF values from DP-only samples. Across 11 alternating runs
after three warmups, median parse times were 25.73 vs 25.28 ms and 150.87 vs
150.97 ms respectively. Through grouping they were 39.61 vs 38.85 ms and 163.21
vs 164.11 ms. Repeat with equivalent outputs, header projection and the usual
production embed builds before drawing performance conclusions.

## Implementation and review

The built-in registry stays internal. Optional modules register on import. A
table reader can return columns synchronously or after decoding bytes. Delimited
URL and inline data use the same path, including template fields. The row
adapter uses the existing materializer. Binary column readers that cannot apply
requested conversions still use records for those conversions. We kept the
existing numeric specialization and deferred short-row tuning.

Only documented `columns` supplies synthetic headers. Repeated header names use
the last value. Explicit conversions also run after asynchronous row reads.
Review exposed two schema inconsistencies. Converted fields now extend known
empty schemas, while null directives leave absent fields absent. This also
prevents spurious descriptor conflicts. Bookmark failures report HTTP status,
invalid JSON or network failure without including query strings or data URLs.

A clean install resolved neither version of Vega Loader. The 25 differential
fixtures passed. Counting calls into D3 confirmed one tokenization per
header-only CSV, TSV and DSV, including explicit parse fields. The full unit
suite passed before review, then 537 focused tests passed with the fixes. Core,
App and Playground passed type checks and production builds. Minimal bundle,
dependency and release checks and both Playground upload tests passed.

In Chromium 156, the minimal build rejected BED before import and returned
identical rows after import on both execution paths. Both paths agreed on the
legend example's 18 records after setting and clearing category selections. The
standalone App restored a remote bookmark from its hash, changed persistence
contexts and reported a missing list. It loaded TSV sample identities and CSV
metadata with the expected display names and numeric values.

A disposable binary reader delegated decoded text to TSV. Main and worker reads
passed five cases each, including disabled inference, attached fields and an
empty table. Across 40 alternating pairs after six warmups, native and delegated
medians from decoded text through the returned 50,000-row block were 8.0 and 8.0
ms with typed columns, 8.0 and 7.9 ms with annotations and 5.3 and 5.2 ms with
projection. We checked equivalent blocks before timing. These figures exclude
byte decoding and decompression.

## Trimming and final comparison

The first implementation (`bbcc3b469`) added 57 net production JavaScript lines.
Sharing inline array handling across named, inline and metadata inputs, using
Core's response loader for metadata and centralizing schema extension removed 70
net lines (96 added, 166 deleted). The branch totals 345 added and 358 deleted
against `20cc873f9` across packages, excluding tests, comments and declarations.
The metadata test now uses real Response objects. The two projection tests
observe the registered reader directly. Row consumers can also await a table
reader and use the standard row materializer.

The final suite passed 6,549 tests in 632 files and both Playground upload
tests. Type checks, lint on the changed files, builds, dependency, minimal
bundle and release checks passed. Gzipped UMD sizes in bytes fell from 670,689
to 668,155 for Core and from 1,354,736 to 1,351,562 for App. The disposable
reader passed the host and worker checks again, including a separate comparison
of row results. Final native and delegated times were 7.95 and 7.90 ms typed,
8.10 and 8.00 ms annotated and 5.30 and 5.30 ms projected.

With the matched short-row history described above, the baseline and final
column readers took 13.76 and 13.16 ms for ordinary CSV (50 pairs). Both cohort
runs validated 243,000 ordered records and 900 groups. Median times through
grouping were 37.85 and 37.68 ms for narrow tables and 161.64 and 168.11 ms for
wide tables (11 pairs). Reversing the initial order in a fresh process gave
38.08 and 37.65 ms narrow, 163.51 and 157.86 ms wide (13 pairs). The difference
for wide tables changed sign.

Chromium verified the same 50,000 ordinary records and both cohort outputs in
production builds. With eight alternating pairs per page order, median startup
times in ms varied with the order in which the pages were created.

| Embed       | Baseline first, baseline / branch | Branch first, baseline / branch |
| ----------- | --------------------------------: | ------------------------------: |
| Core        |                     34.95 / 38.40 |                   42.85 / 38.05 |
| Core worker |                     29.20 / 29.20 |                   28.35 / 28.35 |
| App         |                     36.95 / 44.85 |                   42.80 / 42.75 |

These runs support removing duplicate work while retaining comparable parsing
costs. They do not establish an overall startup speedup.
