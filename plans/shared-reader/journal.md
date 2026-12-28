# Shared reader evaluation

The [plan](shared-reader-plan.md) follows the exploratory work for
[#783](https://github.com/genome-spy/genome-spy/issues/783) against
`20cc873f91891ff4519defa0daa3b5bac33c4419`. These results describe disposable
prototypes. Repeat the comparisons on the shipping diff.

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
