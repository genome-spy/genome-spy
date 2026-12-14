# WebGPU optimizations for tile-based GPUs

[Issue #829](https://github.com/genome-spy/genome-spy/issues/829) identified
temporary MSAA storage, parent pass boundaries, and point compaction reads as
three opportunities. Each change stays inside the experimental WebGPU renderer.
Core continues submitting ordered draw scopes and retained mark data through the
existing renderer interface.

## Implemented

- **Transient MSAA.** Request transient storage on the four-sample attachment
  when the browser exposes the flag. Keep the resolve sampleable for
  compositing. The texture pool owns the fallback and lifetime.
- **Parent pass merging.** Draw a ready group composite and the next compatible
  single-sampled marks in the same parent pass. Keep the source checked out
  until encoding finishes. Frames with point compaction use the previous
  schedule because merging slowed the mixed workload.
- **Point series layout.** Build one packed layout and move whole words used
  exclusively by paint or picking into a second region. Shared words and aliases
  stay together, so the split preserves backing size and exact positions.
  Retained shrinks use the existing buffer capacity to locate the paint region.
  Full-capacity updates use a single upload.

## Measurements and verification

Benchmarks used headed Chrome on Apple M5 at DPR 2. Each candidate ran against
its corresponding prior path. The full example runs used a fixed semantic-score
sample so both layouts submitted identical draw ranges.

| Workload                                 | Result                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Full-size transient MSAA target          | 23.4 MiB nominal multisample backing eligible for memoryless Metal storage. Frame time stayed within run-to-run variation. |
| Nested opacity and compatible draws      | 26 → 16 render passes and 17% lower median paired GPU frame time.                                                          |
| Sparse view over 500,000 analytic points | 22% lower GPU frame time and 56% lower compaction time when rebuilding the visible list.                                   |
| MERFISH Yearbook, 4× UMAP pan            | 4.8% lower full-chart GPU time and 12.3% lower compaction time.                                                            |
| MERFISH Yearbook, 4× tissue pan          | 2.3% lower full-chart GPU time and 9.9% lower compaction time.                                                             |

The MERFISH overview used direct draws and stayed within run-to-run variation.
The final packed layout simplification preserved frame timings. Final benchmark
images were byte-identical across the compared paths. Renderer unit and GPU
tests covered the texture fallback, nested opacity and MSAA, stable point order,
precision, brushing, and picking after retained uploads. The Core adapter
checks, renderer types, lint, and release policy checks also passed.

## Experiments set aside

- The mixed workload slowed when merging included frames with point compaction.
  The final guard preserves the timings of that control.
- Two uploads slowed lean retained point updates. Packing both regions into a
  single staging array keeps full-capacity updates to one upload.
- Moving geometry to the front of an interleaved record still left each scan
  stepping over the full record stride. The sparse benchmark benefited from
  keeping geometry records contiguous.

Remove this working plan from the branch before merging.
