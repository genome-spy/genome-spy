# Optional numeric columns in worker replies

## Scope and design

A missing BAM tag becomes a present field with value `undefined`. A transform
such as `flattenCigar` can repeat that field thousands of times. One such value
makes the whole array ineligible for numeric typed storage. Cloning the array
then costs several milliseconds on the main thread.

Use the existing columnar dictionary for repeated optional numbers. Let
`worker/packTable.js` make the choice for ordinary arrays when numeric packing
fails. Preserve the existing typed paths, source publication policy and storage
for sparse arrays. No source-specific rules or new wire type. Removing the
worker decision should leave consumers and specifications unchanged.

Preserve three distinct cases in `columnar/table.d.ts` and its readers. A hole
is absent, an invalid bit represents null, and an explicit undefined label
represents a present value. Check cross-block sorting, dictionary combination,
grouping and selected rows after structured cloning. Compare the ONT zoom
against master in Chrome with WebGPU.

## Initial experiment

On the merged boolean dictionary baseline (#1107), 215 reads yielded 152,380
phase-set entries in three exports. One number and undefined accounted for all
of them. Encoding at the source and at the worker boundary gave similar message
times. Indexed columns also avoided cloning the array but needed two 32-bit
indices per entry. Byte dictionary codes were sufficient.

## Implementation and review

The worker now tries typed storage first. When a nonnumeric cell prevents it,
the dictionary encoder looks for the first non-nullish value, stopping at a
hole. This avoids separate attempts for null-prefixed categories and optional
numbers. Only the transfer path tries numbers. The numeric case uses the
existing eight-rows-per-level threshold with a cap of 256 levels. Negative zero,
nonfinite values, sparse columns and mixed numeric and nonnumeric labels fall
back to ordinary storage. A late null can cause a second scan.

Regression tests reproduced two assumptions about undefined. A leading sort key
with a single undefined label could be mistaken for an uninitialized key across
blocks. An out-of-range dictionary lookup could match an actual undefined value,
allowing a wider code to wrap. Collect now tracks whether it saw a key.
Gathering checks the destination bounds before comparing labels.

The review also exercised equivalent ordinary and encoded inputs through
grouping, sorting, filters, aggregation and scale domains. The worker tests
cover repeated selections, retries and explicit undefined values. The change
requires no schema or source updates.

## Final comparison

Compared master `b8de4999e` with `662cd2549` using Chrome for Testing
151.0.7922.34 on Apple Metal, WebGPU, a 1280 × 850 view and a 60 Hz display. The
example was `examples/core/lazy-data/na12878-ont-pileup.json`, with the default
public fields and cached BAM ranges. Wheel input zoomed from about 3,201 to 430
bp around chr6 at 32,586,620 and back, taking 1.1 s in each direction. Runs
alternated in baseline, branch, branch, baseline order with one warmup and three
measured sweeps per visit.

The first read of `MessageEvent.data` includes deserialization. The full handler
also includes the synchronous callback. Separate replays repacked the retained
worker outputs and sent real messages, with three warmups and 14 measurements
per visit. These replays exclude graph recomputation and drawing.

| Median, ms                             | Master | Branch |
| -------------------------------------- | -----: | -----: |
| First read, live                       |   3.90 |   0.35 |
| Main thread handler, live              |   4.20 |   0.60 |
| First matching draw duration, live     |   3.90 |   4.35 |
| Dispatch to end of matching draw, live | 121.10 | 120.70 |
| Worker packing, replay                 |  27.10 |  28.15 |
| Worker postMessage, replay             |   3.50 |   0.70 |
| Round trip, replay                     |  34.55 |  29.25 |

The six changed exports had the same row counts. The matching draw had 11,527
mismatch rows, and the post-gesture screenshots matched. A separate inventory
replay verified the ordered phase-set checksums, own-cell presence and undefined
counts on both sides of the message. The large reply went from 153,035 to 661
ordinary array entries, adding 152,380 transferred code bytes.

The repeatable benefit here is less main-thread work on receipt. The extra
worker packing time is included in the replay totals. This single cached window
does not establish smoother frames. Presentation intervals over 24 ms ended
within 110 ms after the reply in three of six baseline sweeps and four of six
branch sweeps. Both had a median of 2.5 such gaps across the gesture. The
remaining worker preparation time is a separate profiling question.
