# GenomeSpy’s columnar dataflow refactoring

[Grand plan](columnar-consistency-plan.md) · [Full journal](journal.md)

The engine was already fast. The audit found that seemingly incidental details could change an answer or multiply memory use. In one reproduction, sorting two files together and filtering out the middle row produced Window row numbers of 1, 1 or 1, 2 depending on the column representation. In another, Bin allocated 262,144 edge slots for 512 rows.

The project kept the synchronous graph, immutable columnar blocks, host-owned I/O and explicit worker boundary. It made each operation responsible for declaring which fields it needs and preserving the properties of the data it passes on.

## What changed

**Files describe where rows came from.** Facets and explicit grouping determine which rows participate in a calculation. Window, JoinAggregate, self-Lookup and other operations now work across files within a facet. Sorting rows from different files together no longer creates accidental calculation boundaries. Each file must be tabular, including JSON input, but files may have different schemas.

**Readers can skip unused columns.** The motivating case was a patient cohort with different samples in each file. A prototype recognized a particular sequence of filter, regexFold and project. It was fast but brittle. The replacement propagates field requirements backward through individual operations and resolves them against each file’s schema. When a requirement is unknown, the reader keeps the data. A sample with only a depth column still produces a row when the view requests only allele frequency. The header tells the fold that the sample exists, even when the reader skips its depth values.

**Storage is part of correctness.** Copies should preserve narrow numeric columns. Generated coordinates use unsigned 32-bit storage when their range permits it. Tests check physical storage as well as output values. The engine reuses existing dictionaries for Lookup, genomic linearization and viewport filtering. Building a dictionary solely for Lookup cost more than it saved in the measured case.

**Missing values retain their meaning.** Arrow nulls, numeric NaN and absent fields remain distinguishable on input. Operations define how they handle each case. For example, a missing stack measurement leaves the next segment intact. Genomic linearization drops records with missing, empty or non-finite requested positions. An explicit linearization therefore affects subsequent aggregate counts. Unknown contigs still raise an error.

**Transform authors have fewer decisions to repeat.** Shared helpers handle field derivation, pass-through columns, filtering and ordering. The review implemented a negative log transform and a first-row-per-sample filter without changing the graph or worker protocol. Source authors still face more choices around decoding, publication and lazy loading. Small consumers such as sample metadata can materialize rows locally.

## What the measurements showed

The original patient dataset was unavailable. A synthetic cohort used 300 patient files, 900 samples and 300 variants per patient. The delimited reader preserved all 243,000 output rows.

| Experiment | Before | After |
| --- | ---: | ---: |
| Delimited cohort with 80 unused columns | 337.1 ms | 156.2 ms |
| Typed source storage for that cohort | 61.34 MB | 3.74 MB |
| Same cohort without extra columns, longer run | 38.2 ms | 38.5 ms |
| Five-file Parquet decode with 80 extra columns per file | 2.057 ms | 0.546 ms |

CSV and TSV still download and scan every byte. The storage figures cover typed source buffers, not peak memory. The Parquet timings exclude network access.

At the [final review checkpoint](journal.md#cumulative-results), all isolated comparisons passed against the reference implementation. Grouped categorical coverage ran 18–23% faster. Other measured workloads stayed within about 3% of baseline. Across 53 commits including concurrent work, Core’s data directory gained 90 net production JavaScript lines. That count excludes the subsequent follow-ups.

## What the review caught

A filtered Arrow reply containing one row still sent 100,000 labels to the host. The fix sent just the selected label. Nested Project on two interleaved files reduced output storage from 2,000,000 array slots to 2,000. Other fixes let sliding Window calculations recover after a non-finite value left the frame. The added checks had a cost in some focused tests, including up to 4% for sliding sums.

Five further PRs addressed lazy publication, BigBed schemas, malformed JSON, author guidance and App selection restoration.

## After the final review follow-ups

Those five PRs merged. [#1104](https://github.com/genome-spy/genome-spy/pull/1104) and [#1105](https://github.com/genome-spy/genome-spy/pull/1105) improved restoration while lazy data is pending. Two limitations remain worth remembering. [#1103](https://github.com/genome-spy/genome-spy/issues/1103) tracks replay that can rerun sampling or random expressions. [#924](https://github.com/genome-spy/genome-spy/issues/924) tracks regenerated record IDs that can make a selection point to a different row. The [prototype for clearing affected selections](https://github.com/genome-spy/genome-spy/pull/1106) was closed without merging. Rematching by key remains deferred until a concrete use case warrants it.

The most useful rule for future work is to describe what an operation requires and preserves, then test it against different storage layouts and file boundaries. A fast special case tied to one sequence of transforms is hard to maintain, and checking output values alone can miss the largest regressions.
