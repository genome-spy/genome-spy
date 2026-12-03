# GPU-linked brushing through data fields

## Implemented

- A mark can test an interval brush against its data fields. An explicit
  projection can mix field and channel targets. The `"project": "source"`
  shortcut uses the quantitative coordinate fields from a single declaring unit
  view. The public paired example intersects two independently scoped brushes
  through `test.and`.
- Core resolves field targets and retains the existing host predicate path.
  WebGL and WebGPU use selection bounds with retained point data. A field
  projection can reuse a compatible position input. WebGL uses a separate float
  input when a matching position uses integer packing.
- The [grammar reference](../../docs/grammar/conditional-encoding.md#linking-different-embeddings)
  documents the supported projection forms and the
  [paired scatterplot example](../../examples/docs/grammar/conditional-encoding/paired-scatterplots.json).
  The Core changeset records the feature.

## Verified locally

- Chromium on both GPU backends checked half-open bounds, missing values,
  recoloring as the interval changes, clearing, and reordered replacement data.
  Scatterplot collector revisions stayed stable during brush updates.
- Focused tests checked source resolution, mixed field and channel predicates,
  interval edge cases, the existing endpoint and legend paths, and conditional
  order shader generation. They also checked the WebGL packed-position fallback
  and the WebGPU diagnostic for mixed input types.
- Workspace type checks passed after the benchmark switched to the production
  category filter. Schema generation and release validation also passed.

## Disposition of remaining work

- WebGPU rejects mixed comparison representations for one brush component on
  one mark during setup. Supporting separate bounds for those representations
  was dropped from this change. Direct field targets remain outside the scope
  of raster marks.
- The synthetic regression is the merge coverage for linked recoloring. The
  exhaustive browser matrix for picking, tooltip, pan and zoom, sorting, and
  host renderer combinations was dropped as a merge requirement.
- The full-cohort HDMA frame-time comparison and instrumentation for every point
  upload, membership scan, and GPU readback were dropped as merge requirements.
  The collector-revision assertion verifies dataflow stability for the
  synthetic case. No full-cohort performance result is claimed.
