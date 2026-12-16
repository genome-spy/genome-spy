# Pearson matrices in aggregate

[Issue #836](https://github.com/genome-spy/genome-spy/issues/836) needs a matrix
whose indices match the positions and IDs collected for each group. Following
[the review](https://github.com/genome-spy/genome-spy/pull/840#issuecomment-7737267663),
compute it alongside the ordered `values` reducer from #837. This replaces the
unreleased expression transform and its six temporary arrays. Custom statistics
and regular-grid layout can wait for concrete use cases.

## One milestone completed

`feat(core): compute Pearson correlation matrices in aggregate`

- Added `pearsonRMatrix` and `pearsonR2Matrix` to `AggregateParams.ops` in
  Core's `src/spec/transform.d.ts`. Views and one-shot analysis share
  `src/data/columnar/transforms/aggregate.js`. Only its two new reducers use the
  kernel. Window and joinaggregate retain their scalar operations.
- Verified aligned rows and sorted, collected observations. Both paths use
  pairwise finite readings and the same packed lower triangle for `value`
  (Float64Array) and `count` (Uint32Array). Tested missing data, constant
  vectors, extreme scales, group order and a group of 1,025 vectors.
- Checked the
  [Pan-UKB recipe](https://github.com/genome-spy/genomespy-dataset-recipes/blob/ec3fc6e524993e2b872427d7bbbf00739abec907/recipes/pan-ukb-ldl-gwas/specs/overview.json#L44-L62)
  locally with #841 and #842. Replace the last `values` with `pearsonR2Matrix`,
  name the result `ld` and drop the `pairwise` step. The largest full-resolution
  group had 622 rows. The whole-genome overview had 5,147 rows across 22
  autosomes. Applications can bound the work by filtering or windowing the
  input.

## Final scope

- Discarded the separate `pairwise` transform, custom expressions and their
  distance and parameter-update tests. The two Pearson operations cover the
  requested calculation. The sensor example shows how the labels and counts
  align with the results.
- Removed the proposed 1,024-vector limit and verified both operations with
  1,025 vectors.
- Dropped matrix layout and caching from this PR. A local APOE prototype used
  #850 for the connectors and selected the visible rows and columns in the
  application. #843 tracks reuse of intermediate results separately.

## Local measurements

Compared the original expression and the revised aggregate on pre-split vectors
of 489 readings in headless Chrome 159 on an Apple M5. For each level, scanned
for the most rows in a single chromosome within the largest aligned load from
#842, including flanks. The overview loads all 22 autosomes. Times are medians
of five warm runs before layout. Memory is the sampled increase in renderer RSS
over the loaded input during a separate first run. It includes runtime overhead
and can miss brief peaks.

| Bin (bp)     | Rows  | Old ms | New ms | Old MiB | New MiB |
| ------------ | ----- | ------ | ------ | ------- | ------- |
| All variants | 622   | 70.1   | 44.4   | 18.2    | 7.5     |
| 128          | 363   | 28.2   | 16.1   | 8.5     | 4.8     |
| 512          | 374   | 28.8   | 16.7   | 8.6     | 4.8     |
| 2,048        | 381   | 29.6   | 17.3   | 8.7     | 5.3     |
| 8,192        | 381   | 30.0   | 17.4   | 8.8     | 5.2     |
| 32,768       | 381   | 29.4   | 17.5   | 8.9     | 5.0     |
| 131,072      | 381   | 29.8   | 17.3   | 8.7     | 5.1     |
| 524,288      | 5,147 | 234.6  | 194.9  | 54.4    | 33.4    |

Counts, positions and IDs matched across 1,360,973 packed entries. The maximum
absolute r² difference was below 1.8 × 10⁻¹⁴. These windows contained no missing
calls, so the timings cover complete vectors only.
