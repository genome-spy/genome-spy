# Coverage

The `"coverage"` transform computes
[coverage](<https://en.wikipedia.org/wiki/Coverage_(genetics)>) for overlapping
segments. The result is a new list of non-overlapping segments with the coverage
values.

Coverage combines intervals from all files in each facet. To calculate coverage
separately for each sample, facet by sample before applying the transform.

Sort the combined input by start. When using `chrom`, keep each chromosome's
intervals together and sort by start within each chromosome. If the files
are sorted individually, you can sort their combined rows with
[`collect`](collect.md) before computing coverage.

```json
[
  { "type": "collect", "sort": { "field": ["chrom", "start"] } },
  { "type": "coverage", "chrom": "chrom", "start": "start", "end": "end" }
]
```

To summarize the distribution of interval labels, see
[`categoricalCoverage`](categorical-coverage.md).

## Parameters

SCHEMA CoverageParams

## Example

Start with two overlapping segments.

| start | end |
| ----- | --- |
| 0     | 4   |
| 1     | 3   |

Apply the coverage transform to their `start` and `end` fields.

```json
{
  "type": "coverage",
  "start": "start",
  "end": "end"
}
```

The result partitions the coordinates into spans with constant coverage.

| start | end | coverage |
| ----- | --- | -------- |
| 0     | 1   | 1        |
| 1     | 3   | 2        |
| 3     | 4   | 1        |

## Interactive example

The following example demonstrates both `"coverage"` and `"pileup"` transforms.

EXAMPLE examples/docs/grammar/transform/coverage/coverage-pileup.json
