# Data loading progress

## Goal

Show meaningful progress for a long eager URL download and keep the user
informed while GenomeSpy prepares the downloaded data. Show the indicator in its
track after layout and use a full-canvas fallback before track coordinates are
available.

| Stage                                             | Label                                 |
| ------------------------------------------------- | ------------------------------------- |
| Request or download, first 500 ms                 | `Loading...`                          |
| BAM or Tabix index and header setup, after 500 ms | `Loading index...`                    |
| Download, after 500 ms with a reliable byte total | `Loading (46%)`                       |
| Download with an unknown total                    | `Loading...`                          |
| Body received, parsing and applying transforms    | `Processing...`                       |
| Data ready or request failed                      | Existing completion or error behavior |

A single 100 MB response transferred at 100 Mbps takes about eight seconds. The
first percentage should appear near the 500 ms mark on that test, then advance
through several distinct values before `Processing...`. A response that finishes
within 500 ms never shows a percentage. A brief parse can finish before the next
paint. Give the browser an opportunity to paint before potentially expensive
synchronous processing whenever the visible indicator changes to
`Processing...`.

The eager URL implementation covers single-file downloads. Multi-file
descriptors retain indeterminate downloads and enter processing after the
descriptor body readers finish, before format parsing. Their existing gzip
decompression and JSON decoding can run within those body readers. Lazy tiles,
named-data updates, progress within a transform, and aggregated percentages
across sources are outside this release. Views attached or first shown after
launch can show source activity, but a `Processing...` overlay through their
deferred batch settlement is outside this release.

## Indexed viewport reads

BigWig, BigBed, BAM, and Tabix readers already supply byte counts for a viewport
query. Forward those counts when one reader call covers the load, including
BigWig's multi-region call for a single file. Reuse the eager download delay and
throttling. BAM and Tabix show `Loading index...` if index and header setup is
still pending after the delay. Cached handles skip that label. Descriptor setup
and windows with independent reader calls use `Loading...`.

FigWig uses the same callback for raw reads, including streaming within a
coalesced range. Summary queries keep the spinner while discovering ranges.

Keep the meter scoped to the interval request and discard callbacks after
cancellation or completion. When a percentage was visible, paint `Processing...`
before packing or parsing the reader's result. The existing registry and
readiness API retain their contracts. Check delayed progress, canceled and
concurrent reads, and completion in the lazy-source tests.

## Ownership and contract

- [`UrlSource`](../../packages/core/src/data/sources/urlSource.js) owns its
  fetch, parsing, and abort signal. Count body bytes there, before explicit gzip
  decompression, and publish progress for the active attempt only. Read the body
  through a single stream and keep the existing response readers, formats, parse
  order, descriptor error handling, and publication path.
- Extend [`DataLoadingEntry`](../../packages/core/src/types/embedApi.d.ts) with
  an optional `activity` field while `status` is `"loading"`. Use
  `{ phase: "index" }`,
  `{ phase: "download", bytes?: { received: number, total: number } }`, or
  `{ phase: "processing" }`. The existing
  [registry](../../packages/core/src/genomeSpy/loadingStatusRegistry.js)
  delivers detached entries through the current `update` event. A replacement
  starts with no byte counts. Remove the activity on completion or error. Keep
  source IDs, authored locations, and the public loading states compatible.
- Keep the 500 ms gate in the download reporter. Start its clock when the single
  resolved data URL is fetched, after any `urlsFromFile` manifest has been read.
  The manifest request stays indeterminate. Reveal the latest counts at the gate
  if the current data body is still open. If headers or bytes arrive later,
  reveal on the first eligible sample. Coalesce numeric updates to at most one
  every 100 ms and publish only a changed whole percentage. Publish the end of
  the download immediately so queued updates cannot overwrite `Processing...`.
  Format the percentage in the UI and only show values below 100%.
- Use a positive, safe integer `Content-Length` with no HTTP content coding. On
  CORS responses, require a readable `Access-Control-Expose-Headers` list that
  explicitly names `Content-Encoding`. The host exposes both header names so the
  browser can distinguish an absent encoding from a hidden one. A `.gz` file
  served without HTTP coding can count file bytes before GenomeSpy decompresses
  them. Ambiguous or mismatched lengths stay indeterminate.
- The
  [indicator manager](../../packages/core/src/genomeSpy/loadingIndicatorManager.js)
  computes track labels from visible consumers' live dependencies, including
  lookup side inputs. Keep error precedence. Show a percentage when exactly one
  source is active and has byte counts. Show `Loading index...` or
  `Processing...` when all active sources share that phase. Use `Loading...` for
  other combinations.
- The full-canvas fallback summarizes the unique sources of unpositioned tracks.
  It gives way to track overlays when they can display an active label. The
  existing fatal launch error path handles engine errors.
- [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
  awaits loaders before settling the initial graph. Live URL reloads for
  initialized endpoints normally settle in the publication transaction.
  First-show and insertion batches suspend new endpoints until all their loaders
  finish. Source activity leaves those boundaries and `awaitVisibleLazyData()`
  semantics in place.
- Public listeners can receive additional updates with `status: "loading"`. Keep
  readiness checks on status or error transitions and removals, so progress-only
  notifications do not cause repeated branch traversal in
  [data readiness](../../packages/core/src/view/dataReadiness.js). Have
  [Playground](../../packages/playground/src/editor/codeEditor.js) track loading
  errors from the initial snapshot and deltas, refreshed when an error is added,
  changed, cleared on retry, or removed with its source. The public `embed()`
  result becomes available after startup, so the built-in overlay shows the
  initial progress directly.

Three.js provides per-file progress through `FileLoader` and item progress
through `LoadingManager`. GenomeSpy can follow the same distinction using its
existing source registry. A timer-based estimate would give no useful measure of
parser or transform work. A separate `HEAD` request cannot establish that the
body exposed by Fetch and the header use the same encoding. Use the original
response stream and treat `Processing...` as an indeterminate phase.

- [Three.js FileLoader](https://threejs.org/docs/pages/FileLoader.html)
- [Three.js LoadingManager](https://threejs.org/docs/pages/LoadingManager.html)
- [Fetch Standard on content coding](https://fetch.spec.whatwg.org/#http-network-fetch)
- [Fetch Standard on CORS-filtered response headers](https://fetch.spec.whatwg.org/#concept-filtered-response-cors)
- [HTML Standard on rendering opportunities](https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model)

## Implementation milestones

### 1. Publish eager URL activity

- Extend the registry, embed types, and URL body reader. Clear progress at the
  end of the single data response, before explicit decompression or format
  parsing. Put the attempt's reporting timer and stream checks under the
  existing cancellation guard. Close the reporter before any terminal status,
  including when a sibling descriptor fails, so a late chunk cannot reopen a
  settled attempt.
- Add focused `urlSource` and registry coverage using gated response streams and
  a controlled clock. Cover the 500 ms boundary, dispatch rate, unknown or
  incompatible lengths, gzip file and HTTP content coding, abort/replacement,
  parse failure, and detached public entries. Cover a slow manifest followed by
  a sub-500 ms data response. Keep text and binary readers and the order and
  skip policy of multi-file URLs in the relevant regression tests.
- Document the additive field and extra update cadence in the
  [instance API reference](../../docs/api/instance.md). Update readiness and
  Playground subscribers in the same milestone so adding progress events does
  not add per-tick scans. Verify retry, error removal, and source disposal.
  Tentative commit `feat(core): report eager URL loading activity`.

### 2. Present progress at startup and on track reloads

- Render the labels from source activity. Let the browser host offer a bounded
  rendering opportunity per visible transition to `Processing...` before
  synchronous parsing, including after fast or unknown-length downloads. Give
  the first animation frame time to render the label and resume on the next
  frame. Rearm the frames when another label becomes visible and keep the
  original timeout in effect. Skip the wait if the overlay cannot paint and
  allow cancellation or replacement during the wait.
- Verify both overlay placements in the browser with a paced response. Force an
  early layout while the source is still loading and check that the full-canvas
  indicator gives way to the track overlays. Use a frame probe and a
  parser-start marker to check for a `Processing...` frame before deliberately
  synchronous parsing, including after a sub-500 ms or unknown-length transfer.
  Exercise a lookup with a separately loading side input, a shared URL used by
  two visible tracks, and replacement during a download. Confirm an aborted
  attempt cannot republish a delayed percentage. Check that inserting or first
  showing a view still waits for its batch transforms. Use the existing overlay
  path across renderers.
- Describe the delay, labels, and when progress is available. Add one Core
  changeset for the implemented feature. Tentative commit
  `feat(core): show download and processing progress`.

## Integration verification

- Throttle a same-origin, known-length 100 MB response with no HTTP content
  coding to about 100 Mbps in a browser. Use a generated or local test payload
  so repository fixtures stay small. Verify the startup label sequence, multiple
  advancing percentages, and the indicator clearing once the visualization is
  ready. Repeat with a response under 500 ms and a response with an unknown
  length. Use a browser filmstrip to verify that `Processing...` can paint
  before deliberately synchronous work.
- Fetch a gzip-encoded HTTP response from a second local origin with
  `Content-Length` readable and `Content-Encoding` hidden by CORS. Confirm the
  browser decodes the body and no percentage is shown. Use a real server
  response so the test exercises browser filtering and decoding.
- Open the
  [scored RefSeq genes](../../examples/docs/examples/genomic-data/scored-refSeq-genes.json)
  example to exercise a hosted gzip file. Change the sample in the
  [ASCAT example](../../examples/docs/examples/genomic-data/ASCAT-algorithm.json)
  to exercise reactive reloads and competing sources. Confirm that unsupported
  totals stay indeterminate and that tracks still render and update.
- Run focused unit and browser tests, affected workspace type checks, and the
  release checks for the implemented change. Retain the plan on the branch while
  work is in review and retire it before merge.

Both milestones are implemented. Chromium exercised a real 100 MB transfer paced
at 100 Mbps, a fast URL reload, and a cross-origin HTTP gzip response. The
hosted RefSeq and ASCAT examples rendered, and changing the ASCAT sample from
S96 to S17 reloaded the data and cleared the indicator. Core and App integration
tests also cover shared and lookup inputs, replacement, and source outcomes.

Removing the feature would drop the optional registry metadata, URL stream
meter, and label selection. The dataflow publication and readiness contracts,
specifications, and renderer paths need no dependencies on progress.
