# Data loading progress

## Goal

Show meaningful progress for a long eager URL download and keep the user
informed while GenomeSpy prepares the downloaded data. Apply the same behavior
to the startup overlay and to track overlays for later URL reloads.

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
paint. Give the browser an opportunity to paint when transitioning from a
percentage to potentially expensive synchronous processing.

The first release covers eager URLs. Multi-file descriptors retain indeterminate
downloads and enter processing when the descriptor batch has finished loading.
Indexed windows, lazy tiles, named-data updates, progress within a transform,
and aggregated percentages across sources are outside this release.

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
- For the first version, keep the 500 ms gate in the download reporter. Count
  from request start and reveal the latest counts at the gate if the current
  body is still open. If headers or bytes arrive later, reveal on the first
  eligible sample. Coalesce numeric updates to at most one every 100 ms and
  publish only a changed whole percentage. Publish the end of the download
  immediately so queued updates cannot overwrite `Processing...`. Format the
  percentage in the UI and only show values below 100%.
- An acceptable denominator is a positive `Content-Length` for an unencoded
  response whose headers can be inspected. Under HTTP content coding, Fetch may
  expose decoded bytes while `Content-Length` describes encoded bytes. CORS can
  hide `Content-Encoding`, so require a trustworthy decoded-body length to
  enable progress for such an origin. An unencoded response containing a `.gz`
  file can count the compressed file bytes before GenomeSpy decompresses them.
  Fall back to `Loading...` when lengths are absent, mismatched, or ambiguous.
  Determine whether the data host needs to provide a decoded length before
  enabling determinate progress for its cross-origin files.
- The
  [indicator manager](../../packages/core/src/genomeSpy/loadingIndicatorManager.js)
  computes track labels from visible consumers' live dependencies, including
  lookup side inputs. Keep error precedence. Show a percentage for one active
  source with byte counts. When several sources are active, show `Processing...`
  if all are processing and `Loading...` otherwise. Deduplicate shared sources
  before applying the same rule to the full-canvas startup overlay.
- At startup,
  [`ColumnarViewBinding`](../../packages/core/src/data/columnarViewBinding.js)
  awaits loaders before settling the initial graph. Send the existing
  [`GenomeSpyBase`](../../packages/core/src/genomeSpyBase.js) startup indicator
  a processing phase at that batch boundary and keep it through launch layout.
  Any further active download takes precedence over that phase. Live URL
  publications normally settle in the publication transaction. Preserve those
  boundaries and the ready/error semantics of `awaitVisibleLazyData()`.
- Public listeners can receive additional updates with `status: "loading"`.
  Ensure those updates do not rebuild
  [Playground diagnostics](../../packages/playground/src/editor/codeEditor.js)
  on each progress tick. Preserve the refresh when a new load clears an existing
  error. The public `embed()` result becomes available after startup, so the
  feature needs the built-in overlay to show progress during initial loading.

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

- Extend the registry, embed types, and URL body reader. Clear progress at body
  end before text/binary decoding or explicit decompression. Put the attempt's
  reporting timer and stream checks under the existing cancellation guard. Close
  the reporter before any terminal status, including when a sibling descriptor
  fails, so a late chunk cannot reopen a settled attempt.
- Add focused `urlSource` and registry coverage using gated response streams and
  a controlled clock. Cover the 500 ms boundary, dispatch rate, unknown or
  incompatible lengths, gzip file and HTTP content coding, abort/replacement,
  parse failure, and detached public entries. Keep text and binary readers and
  the order and skip policy of multi-file URLs in the relevant regression tests.
- Document the additive field and extra update cadence in the instance API
  reference. No spec migration is needed. Tentative commit
  `feat(core): report eager URL loading activity`.

### 2. Present progress at startup and on track reloads

- Render the labels from existing registry state. Pass an internal startup
  processing signal from the initial graph settlement boundary. Keep overlay
  placement and error precedence. After showing a percentage, use a bounded
  foreground rendering opportunity at the download-to-processing handoff so
  synchronous parsing does not freeze the old number. Keep headless or hidden
  work off the frame wait and recheck cancellation after yielding.
- Refresh Playground diagnostics when the set of errors changes. Exercise its
  previous-error-to-retry behavior. Verify readiness, shared-source disposal,
  and error attribution using existing Core integration coverage.
- Verify both overlay placements in the browser with a small paced response and
  a parser held open to inspect `Processing...`. Exercise a lookup with a
  separately loading side input, a shared URL used by two visible tracks, and
  replacement during a download. Confirm an aborted attempt cannot republish a
  delayed percentage. Use the existing overlay path across renderers.
- Describe the delay, labels, and when progress is available. Add one Core
  changeset for the implemented feature. Tentative commit
  `feat(core): show download and processing progress`.

## Integration verification

- Throttle a known-length 100 MB response to about 100 Mbps in a browser. Use a
  generated or local test payload so repository fixtures stay small. Verify the
  startup label sequence, multiple advancing percentages, the transition to
  `Processing...` before expensive synchronous work, and the indicator clearing
  once the visualization is ready. Repeat with a response under 500 ms and a
  response with an unknown length.
- Open the
  [scored RefSeq genes](../../examples/docs/examples/genomic-data/scored-refSeq-genes.json)
  example to exercise a hosted gzip file. Change the sample in the
  [ASCAT example](../../examples/docs/examples/genomic-data/ASCAT-algorithm.json)
  to exercise reactive reloads and competing sources. Confirm that unsupported
  totals stay indeterminate and that tracks still render and update.
- Run focused unit and browser tests, affected workspace type checks, and the
  release checks for the implemented change. Retain the plan on the branch while
  work is in review and retire it before merge.

Removing the feature would drop the optional registry metadata, URL stream
meter, startup stage, and label selection. The dataflow publication and
readiness contracts, specifications, and renderer paths need no dependencies on
progress.
