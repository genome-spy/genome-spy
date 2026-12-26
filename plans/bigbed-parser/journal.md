# BigBed parser investigation

## Inputs and method

Base `13876e5df` includes the latest text placeholder fix. The local FUSE spec
selected the float copy. Changed its private URL to the integer file and checked
the import chain, field regex, header and default request. The 61 sample field
names match in order. Across four windows both files returned the same 47,872
coordinate pairs and identical tab-delimited tails. All 2,920,192 sample tokens
were integers from -1 to 100. This is a sample, not a whole-file comparison.

Read intervals with local BBI and reuse decoded features. Bundle the production
factory and test loops with esbuild. Run in blank headless Playwright pages on
Apple silicon. Rotate arm order each round. Report median milliseconds of 21
rounds after 8 warmups, including buffer allocation and column writes. Compare
every value with Object.is, decoding dictionaries first. For the RepeatMasker
experiment only, compare the proposed numeric mapping of strand on both sides.
The prototype covers the measured single-chromosome schemas. It is not a full
reader. Exclude network, decompression, open, rendering and worker
communication. Firefox and WebKit have coarse clocks at this scale. No private
data is tracked.

## Parsing and composition

The trial uses a local cursor and a tight loop over Float64 buffers for both
numeric schemas. Accumulate unsigned digits for tokens up to 15 digits. Check
the delimiter or end before accepting the value. Fall back to Number on the
entire field for signs, fractions, exponents, long or malformed tokens. Empty
and dot become NaN. Mixed schemas use indexOf and ordinary indexed assignments.
Times show production → prototype.

| Workload                 | Chromium 156 | Firefox 157 | WebKit 27.2 |
| ------------------------ | -----------: | ----------: | ----------: |
| 61 int                   |   12.0 → 8.9 |     17 → 13 |      17 → 9 |
| 61 float, identical text |   27.3 → 9.9 |     33 → 14 |      29 → 9 |
| Decimal control          |  12.2 → 11.8 |     19 → 18 |     12 → 10 |
| cCRE                     |    0.5 → 0.4 |       1 → 1 |       1 → 0 |
| Segments                 |    0.9 → 1.2 |       1 → 2 |       1 → 2 |
| RepeatMasker             |    2.2 → 2.8 |       3 → 4 |       3 → 3 |
| Int through filter       |  30.2 → 25.9 |     31 → 29 |     25 → 17 |
| Float through filter     |  41.8 → 25.8 |     47 → 29 |     37 → 17 |

The default-size chr1 window [1,000,000, 1,260,000) returned 21,776 rows. For
the decimal control append .125 to each sample token in the first 8,000 records.
The three mixed tracks use chr1 [1,000,000, 11,000,000) with 7,277, 17,054 and
18,458 records. RepeatMasker contained both strand directions. The transform
trial runs the actual coordinate linearization (chr1 offset zero), RegexFold and
beta ≥ 0 filter, 11 rounds after 4 warmups. Compared all columns and selection
indices. Both versions expand to 1,328,336 rows and keep 1,308,411. This
isolates the operators without view binding or projection.

## Integer priority

An independent five-arm run compared production, the shared digit loop, explicit
sign handling, a delimiter-first integer loop and an unsigned digit check.
Medians below compare production with the shared loop.

| Interval, half open           |   Rows |   Chromium | Firefox | WebKit |
| ----------------------------- | -----: | ---------: | ------: | -----: |
| chr1 [1,000,000, 1,260,000)   | 21,776 | 11.7 → 8.5 | 16 → 14 | 17 → 9 |
| chr17 [7,500,000, 7,760,000)  | 11,530 |  6.9 → 4.4 |   8 → 7 | 10 → 4 |
| chr9 [10,000,000, 11,000,000) | 11,810 |  6.6 → 4.1 |   8 → 7 |  9 → 4 |
| chr1 [30,000,000, 30,130,000) |  2,756 |  1.7 → 1.1 |   2 → 2 |  2 → 1 |

On the dense interval the delimiter-first variant took 8.8, 12 and 9 ms, while
explicit sign handling took 8.6, 13 and 8 ms. No consistent winner. Unrolling
one to three digits hurt WebKit. A separate indexOf pass on every numeric token
regressed the integer case to 17.5 ms in Chromium and 25 ms in Firefox. Avoid
narrowing the columns to fit observed values. A repeated mixed trial with
indexed token bounds and guarded integer reads reduced the Chromium segments
penalty to 0.15 ms and RepeatMasker to 0.34 ms. WebKit improved, Firefox was
close to tied. Measure again with the actual candidate.

## Implications

- Use the signed-integer case to protect semantics. The current integer reader
  silently turns +12 into -488. Validate before accumulation.
- The prototype does the same numeric work for identical text. A small timing
  difference between declarations is not evidence of an intrinsic advantage.
- The mixed trials do not yet justify unconditional removal of every generated
  column writer. Preserve the simpler design where it performs well.
- Dictionary labels are public values. Numeric labels solve a different problem
  from encoding repeated strings. The [plan](bigbed-parser-plan.md) separates
  the two decisions.

## Independent review and follow-up

The reviewer asked for paired timings, a signed-heavy control, short tails,
multi-file packing and comparison with existing dictionary support. These checks
changed the recommendation.

### Paired numeric trial

All four arms consumed the same decoded records in one rotating run. The two
production factories received the corresponding real schema. The candidates use
direct signed digit accumulation (S) or the unsigned digit loop with a Number
fallback for negatives (U). Both are valid for either declaration. Times are
median [p25, p75] ms of 21 samples after 8 warmups.

| Engine   |    Production int |  Production float |              S |              U |
| -------- | ----------------: | ----------------: | -------------: | -------------: |
| Chromium | 13.2 [13.1, 13.4] | 26.9 [26.5, 27.2] | 8.5 [8.5, 8.8] | 8.4 [8.3, 9.0] |
| Firefox  |       16 [15, 17] |       32 [32, 33] |    15 [15, 15] |    13 [13, 14] |
| WebKit   |       18 [18, 19] |       28 [28, 28] |       9 [9, 9] |       8 [8, 8] |

Replacing values by their negative absolute values makes S much faster than U.
Chromium took 9.3 versus 24.3 ms, Firefox 15 versus 39 ms, WebKit 9 versus 19
ms. On the fractional control S and U measured 11.8 and 11.7 ms in Chromium, 19
and 18 ms in Firefox and 10 ms each in WebKit. Choose S to protect signed
integers. Try moving sign handling off the common path during implementation. A
dedicated integer branch still needs a win over S for the same tokens.

The first prototype used equality after advancing past the last token. This made
a short record read as zero after the end. Use start ≥ end for empty numeric
fields. Compared both corrected loops with the production float decoder on a
one-field tail, +12, -0, -1, dot, empty, fraction, exponent, 17 digits and
trailing omissions. They agreed. The real windows had full width and were
unaffected. The ordinary integer decoder fails the +12 case.

### Mixed columns and strand

A shared loop with an inline guarded numeric branch and direct byte codes for
literal plus and minus values reduced mixed cost. Eight parses per timed sample,
divided by eight. Chromium medians in ms were 0.425 → 0.425 for cCRE, 0.800 →
0.825 for segments and 2.263 → 2.263 for RepeatMasker. Firefox and WebKit were
tied or faster on those tracks. Reusing the mixed loop for everything cost
Firefox 16 ms for the integer matrix and Chromium 14.3 ms for the fractional
control. Retain a small numeric loop for wide matrices.

For RepeatMasker, compare the current parser, plain loop with string strand and
the same loop writing byte codes directly. The first two already get a
dictionary through Core. Verified decoded values including a supplemental
fixture with plus, minus, dot, empty and question mark. Measured four windows
per timed sample, 13 samples after 5 warmups, normalized per window in ms.

| Stage                                                      |           Chromium |            Firefox |             WebKit |
| ---------------------------------------------------------- | -----------------: | -----------------: | -----------------: |
| Parse and toSourceUpdate with strand nominated             | 2.68 / 2.58 / 2.68 | 3.25 / 3.25 / 3.25 | 2.50 / 2.00 / 2.00 |
| Parse, createTablePacker and structuredClone with transfer | 4.50 / 4.50 / 4.38 | 5.00 / 5.25 / 5.00 | 5.00 / 4.50 / 4.50 |

There is little evidence for special source-level encoding. Reuse the existing
nominations and transfer encoder for repeated strings. Ordinary small or
unrequested columns can stay plain. The experimental byte writer was bounded to
the tested labels and cannot safely handle arbitrary cardinality unchanged. The
transfer test omits worker scheduling and rendering.

### Two compatible files

Take the first 2,000 records from each copy, assign distinct descriptor values,
and check all 4,000 output rows, including coordinates and labels. Compare
production row parsing plus packRows, an ordinary scalar row loop plus packRows,
and filling common buffers directly, including descriptor ranges. The last arm
uses the unsigned prototype with negative values sent to Number. It assumes
compatible fields, one region and prevalidated layout. Neither the planned
signed scanner nor compatibility checks were included in that timing.
Measurements include allocations. 21 samples after 8 warmups.

| Engine   | Generated rows | Plain rows | Common columns |
| -------- | -------------: | ---------: | -------------: |
| Chromium |            8.1 |         12 |            1.4 |
| Firefox  |             12 |         20 |              3 |
| WebKit   |              8 |          9 |              1 |

A simple replacement of generated row setters would regress this workload. Reuse
the direct writer for compatible inputs. Check the remaining sparse path before
removing the old row code. The experiment does not cover arbitrary sparse unions
or descriptor conflict handling.

## Prototype reproduction

From the experiment worktree run `node tmp/paired.mjs chromium firefox webkit`.
The other scratch runners use the same arguments. Use `runner.mjs` for the first
pass, `integers2.mjs` for four integer windows, `pipeRun.mjs` for the transform
chain, `merged.mjs` for the mixed loop, `extra.mjs` for strand and `direct.mjs`
for both files. They use the original local datasets in place, require installed
browser binaries, and read the worktree parser as baseline. These ignored
scripts are investigation aids only. Run against the stated base before editing
the reader. Compare the eventual complete implementation against that same base
independently.

## Implementation results

Compared `13876e5df` with `87aa8a4a1` on the same machine and windows. The
reader shrank from 424 to 363 lines. No runtime code generation remains. We kept
one signed digit loop for both declarations. Checking the tab inside the loop
improved Firefox over checking it after the loop. Skipping signs saved little on
the main input and was much slower on the negative control.

The first implementation retained ordinary row construction and packRows for
mismatched schemas. For 2,000 integer records followed by 2,000 segment records
this regressed from 4.0 to 7.3 ms in Chromium. Instead, scalar chunks now fill
plain arrays over their own ranges, leaving holes for absent fields. Complex
schemas and conflicts contribute individual records. This keeps the fallback
local without precomputing a union schema. The original two-file profile
attributed 47.7% of samples to packRows alone.

### Browser timings

Median [p25, p75] ms, base → implementation. Same workload definitions and
rotation as above. The paired test uses both actual schemas on identical decoded
records. I compared all output cells, dictionary labels, field order and the
final selection before timing. The signed, fractional, two-file and mixed cases
use their own inputs. The transform cases use 13 samples after 5 warmups. I
timed short cases in batches to reduce the effect of clock resolution. Setup
starts with parsed AutoSQL. Browser timings exclude BBI reads, transfer, graph
binding, network and rendering.

| Case                          | Chromium 156                                | Firefox 157                                    | WebKit 27.2                                 |
| ----------------------------- | ------------------------------------------- | ---------------------------------------------- | ------------------------------------------- |
| Int, dense chr1               | 13.6 [13.2, 13.7] → 10.4 [10.1, 10.4]       | 17 [17, 18] → 14 [14, 15]                      | 19 [18, 19] → 10 [10, 11]                   |
| Float, identical text         | 26.8 [26.5, 27] → 10.2 [10.2, 10.3]         | 35 [34, 35] → 15 [14, 15]                      | 29 [29, 30] → 11 [10, 11]                   |
| Int, chr17                    | 6.95 [6.95, 7.05] → 5.25 [5.15, 5.3]        | 9 [8.5, 9.5] → 8 [8, 8.5]                      | 8.5 [8.5, 8.5] → 4 [4, 4]                   |
| Int, chr9                     | 7.2 [7.2, 7.3] → 5 [4.95, 5.05]             | 8 [8, 8.5] → 7.5 [7.5, 8]                      | 9.5 [9, 9.5] → 4 [3.5, 4]                   |
| Int, short chr1               | 1.762 [1.75, 1.787] → 1.25 [1.25, 1.275]    | 2 [1.875, 2.125] → 1.875 [1.75, 1.875]         | 2.125 [2.125, 2.25] → 1 [0.875, 1]          |
| Int, dense chr1 repeated last | 13.6 [13.6, 13.7] → 10.2 [10.1, 10.3]       | 17 [16, 17] → 16 [15, 16]                      | 19 [18, 19] → 8 [8, 8]                      |
| Negative-heavy control        | 13 [12.9, 13] → 10.9 [10.7, 11.4]           | 18 [17, 18] → 16 [16, 17]                      | 18 [18, 18] → 9 [8, 9]                      |
| Fractional control            | 12.3 [12.2, 12.3] → 12.5 [12.4, 12.6]       | 18 [17, 18] → 19 [18, 19]                      | 12 [12, 12] → 11 [11, 11]                   |
| cCRE                          | 0.444 [0.431, 0.456] → 0.456 [0.45, 0.475]  | 0.688 [0.688, 0.813] → 0.688 [0.625, 0.75]     | 0.625 [0.625, 0.688] → 0.438 [0.438, 0.5]   |
| Segments                      | 0.79 [0.78, 0.8] → 0.82 [0.81, 0.84]        | 1.4 [1.4, 1.5] → 1.4 [1.3, 1.4]                | 1.4 [1.3, 1.4] → 0.9 [0.9, 1]               |
| RepeatMasker                  | 2.24 [2.22, 2.26] → 2.08 [2.06, 2.1]        | 3.2 [3.2, 3.2] → 3 [3, 3.2]                    | 2.8 [2.8, 2.8] → 2.2 [2, 2.2]               |
| Compatible files              | 8.133 [8.1, 8.167] → 1.533 [1.433, 1.6]     | 12.667 [12.667, 12.667] → 2.333 [2.333, 2.667] | 8.333 [8.333, 8.333] → 1.667 [1.667, 1.667] |
| Different scalar layouts      | 3.9 [3.8, 4] → 2.3 [2.3, 2.4]               | 6 [6, 7] → 3 [3, 4]                            | 4 [4, 5] → 2 [2, 3]                         |
| Int through filter            | 30 [29.7, 30.4] → 25.3 [25.2, 25.5]         | 31 [31, 32] → 31 [31, 31]                      | 26 [25, 26] → 15 [15, 16]                   |
| Float through filter          | 44.1 [42.1, 44.3] → 25.3 [25.1, 25.5]       | 48 [47, 48] → 30 [29, 30]                      | 37 [37, 38] → 15 [15, 16]                   |
| Setup, 100 parsers            | 0.933 [0.917, 0.983] → 0.217 [0.217, 0.233] | 4.667 [4.667, 4.833] → 0.5 [0.5, 0.5]          | 1 [1, 1.167] → 0.167 [0.167, 0.333]         |

Integer parsing improved in every measured window. The dense window improved by
24%, 18% and 47% in browser order. Identical numeric tokens take comparable time
regardless of declaration. The fractional control cost 0.2 ms more in Chromium
and 1 ms more in Firefox, with a 1 ms improvement in WebKit. Chromium cCRE and
segments each cost less than 0.04 ms extra. Firefox's integer transform chain
tied the original. These are isolated timings on one machine.

### CPU profiles and optimization

Chromium DevTools sampled at a requested 150 µs interval over 1.8 s after 12
warmup runs. For the dense integer parser alone, 95% of samples were in the
numeric loop including token conversion, about 4% in buffer allocation and 0.1%
in GC. With transforms, parseWindow accounted for 39.7% and the RegexFold block
callback for 50.1% including inherited field gathering (21.3% of the total).
These are inclusive sample shares. The next performance question is how many
inherited columns the actual view needs after expansion. This experiment did not
apply field projection or change the transform.

A second run using Node 26.8.1 and the actual local BBI reader measured the
integer file from getFeatures through filtering, with a warm file cache. Both
versions returned the same output. I alternated their order and collected 21
samples after 9 warmups.

| Stage               | Base median ms | New median ms |
| ------------------- | -------------: | ------------: |
| Read and decode BBI |           9.00 |          8.65 |
| Parse BigBed fields |          10.67 |         11.06 |
| Linearize           |           0.07 |          0.06 |
| RegexFold           |          16.01 |         15.61 |
| Filter              |           1.32 |          1.33 |
| Total               |          37.18 |         36.61 |

Node showed no clear total improvement. The parse quartiles overlapped. Separate
stage medians need not sum to the total median. A 55-window Node CPU profile
gave 11,144 samples, with 29% in the numeric loop and scanner. V8 tracing on 100
successive windows showed TurboFan inlining both numeric helpers into
parseWindow. Map-related deoptimizations occurred during warmup, without a
recurring deoptimization loop.

### Reproduction and checks

In the investigation worktree the ignored runner
`node tmp/compare.mjs chromium firefox webkit` loads the base from Git and the
current implementation from disk. Set `PROFILE=1 ARM=1 ONLY=paired,pipe` for
Chromium profiling, or use arm 0 for the base. The local-file script is
`node tmp/full.mjs`. For compiler diagnostics run
`TRACE=1 node --trace-opt --trace-deopt --trace-turbo-inlining tmp/full.mjs`.
Scratch scripts and raw profiles stay local. The committed ChromHMM benchmark
also passed both groups on 51,359 source rows.

The independent reviewer checked 35,280 records across six configurations. The
follow-up test distinguishes numeric 7 from literal text 007 under the same
field name. All 21 BigBed tests and eight BED tests passed, along with Core
TypeScript, focused lint, and release checks. The change requests a Core patch.
Other pending changes bring the fixed release group to a minor bump.

## Final simplification

The reader shrank from 363 to 344 lines. One chunk loop handles both dense and
sparse windows. The ChromHMM benchmark imports the internal parser directly. The
tests share AutoSQL declarations and window setup.

With a single coordinate write site for plain and typed arrays, the Chromium
integer case after a sparse window took 10.7–10.9 ms across three runs against
9.4–9.9 ms at `436582f88`. Keeping the typed writes separate brought it to 10.5
and 9.9 ms against 10.6 and 9.8 ms in two paired repeats. Moving the numeric
loop into the window function gave less consistent results on WebKit.

Final parser medians in ms against `13876e5df` using the browser method above.
Both declarations share the same scanner. The integer advantage over the old
implementation holds across engines, including after the sparse window.

| Case                  |    Chromium |      Firefox |      WebKit |
| --------------------- | ----------: | -----------: | ----------: |
| Int                   |  13.6 → 9.9 |      17 → 15 |     19 → 10 |
| Float, identical text |  27.4 → 9.9 |      34 → 15 |     28 → 11 |
| Compatible files      | 8.13 → 1.57 | 12.67 → 2.67 | 8.33 → 1.67 |
| Different layouts     |   3.9 → 2.3 |        7 → 4 |       4 → 3 |
| Int repeated last     |  13.4 → 9.7 |      17 → 16 |     19 → 11 |

Chromium cCRE and segment medians rose by about 0.04 ms each. The Firefox
fractional control went from 18 to 19 ms with overlapping quartiles.
