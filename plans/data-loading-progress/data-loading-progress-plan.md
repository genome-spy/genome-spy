# Data loading progress

## Goal

Show meaningful progress for a long eager URL download and keep the user
informed while GenomeSpy prepares the downloaded data. Apply the same behavior
to the startup overlay and to track overlays when already initialized views
reload a URL.

| Stage                                             | Label                                 |
| ------------------------------------------------- | ------------------------------------- |
| Request or download, first 500 ms                 | `Loading...`                          |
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

The first release covers eager URLs. Multi-file descriptors retain indeterminate
downloads and enter processing after the descriptor body readers finish, before
format parsing. Their existing gzip decompression and JSON decoding can run
within those body readers. Indexed windows, lazy tiles, named-data updates,
progress within a transform, and aggregated percentages across sources are
outside this release. Views attached or first shown after launch can show source
activity, but a `Processing...` overlay through their deferred batch settlement
is outside this release.

## Ownership and contract

- [`UrlSource`](../../packages/core/src/data/sources/urlSource.js) owns its
  fetch, parsing, and abort signal. Count body bytes there, before explicit gzip
  decompression, and publish progress for the active attempt only. Read the body
  through a single stream and keep the existing response readers, formats, parse
  order, descriptor error handling, and publication path.
- Extend [`DataLoadingEntry`](../../packages/core/src/types/embedApi.d.ts) with
  an optional `activity` field while `status` is `"loading"`. Use
  `{ phase: "download", bytes?: { received: number, total: number } }` or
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
- In this release, use a positive, safe integer `Content-Length` on a `basic`
  response with no HTTP content coding. An unencoded response containing a `.gz`
  file can count the compressed file bytes before GenomeSpy decompresses them.
  Fall back to `Loading...` when lengths are absent, mismatched, or ambiguous.
  Fetch can expose decoded bytes while `Content-Length` describes encoded bytes,
  and on CORS-filtered responses, a missing `Content-Encoding` can mean the
  server hid it. Cross-origin files, including those hosted on
  `data.genomespy.app`, remain indeterminate until there is a trusted length for
  the bytes Fetch exposes. Decide separately whether the data host should
  provide such a length.
- The
  [indicator manager](../../packages/core/src/genomeSpy/loadingIndicatorManager.js)
  computes track labels from visible consumers' live dependencies, including
  lookup side inputs. Keep error precedence. Show a percentage when exactly one
  source is active and has byte counts. When several sources are active, show
  `Processing...` if all are processing and `Loading...` otherwise.
- While the launch indicator is active, use a single full-canvas overlay and
  evaluate the same rule across unique dependencies of visible consumers. A
  source error takes precedence when selecting that overlay's content. Early
  layouts may give tracks coordinates before launch finishes. Continue using the
  full-canvas placement until launch completes, then resume track-local
  indicators, including any persisting source errors. Keep the existing fatal
  launch error path.
- At startup,
  [ColumnarViewBinding](../../packages/core/src/data/columnarViewBinding.js)
  awaits loaders before settling the initial graph. Send the existing
  [GenomeSpyBase](../../packages/core/src/genomeSpyBase.js) startup indicator a
  processing phase immediately before settlement and keep it through launch
  layout. Later downloads during launch take precedence over that phase. Live
  URL reloads for already initialized endpoints normally settle in the
  publication transaction. First-show and insertion batches suspend new
  endpoints until all their loaders finish. Keep their completion tied to the
  existing batch boundary and leave source status and `awaitVisibleLazyData()`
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

- Render the labels from existing registry state. Pass an internal startup
  processing signal from the initial graph settlement boundary. Let the browser
  host offer one bounded rendering opportunity per visible transition to
  `Processing...` before synchronous parsing or startup settlement. This
  includes fast or unknown-length downloads. Give the first animation frame time
  to render the label and resume on the next frame, with a timed fallback for
  stalled frames. Share the wait between overlapping processing steps for the
  same visible label transition and skip it if the overlay cannot paint. Allow
  cancellation or replacement during the wait and keep headless callers
  independent of the browser host.
- Verify both overlay placements in the browser with a small paced response.
  Force an early startup layout while the source is still loading and check that
  the full-canvas indicator remains the only loading indicator. Use a frame
  probe and a parser-start marker to check for a `Processing...` frame before
  deliberately synchronous parsing, including after a sub-500 ms or
  unknown-length transfer. Exercise a lookup with a separately loading side
  input, a shared URL used by two visible tracks, and replacement during a
  download. Confirm an aborted attempt cannot republish a delayed percentage.
  Check that inserting or first showing a view still waits for its batch
  transforms. Use the existing overlay path across renderers.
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
meter, startup stage, and label selection. The dataflow publication and
readiness contracts, specifications, and renderer paths need no dependencies on
progress.
