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

## Local reproduction

From the experiment worktree run `node tmp/paired.mjs chromium firefox webkit`.
The other scratch runners use the same arguments. Use `runner.mjs` for the first
pass, `integers2.mjs` for four integer windows, `pipeRun.mjs` for the transform
chain, `merged.mjs` for the mixed loop, `extra.mjs` for strand and `direct.mjs`
for both files. They use the original local datasets in place, require installed
browser binaries, and read the worktree parser as baseline. These ignored
scripts are investigation aids only. Run against the stated base before editing
the reader. Compare the eventual complete implementation against that same base
independently.
