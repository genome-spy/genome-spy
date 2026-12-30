# Verification journal

- Generated the Core and App schemas, API docs and schema links. Core and
  embedding examples type-checked. A strict TypeScript consumer registered a
  generator with required fields against the built declarations. Running a
  standalone strict check on the whole source graph instead encounters
  unrelated optional values in urlDescriptor.js.
- The generic example rendered in Chromium in development and production.
  Vite initially inlined its small JSON file as a data URL, which prevented
  base URL inference. The example uses a standalone JSON asset.
- In the local integration worktree, compared GENCODE, cCREs, GC signal,
  narrowPeak, sequence and translation against direct calls. Headless checks
  matched the constructed views, confirmed inherited base URLs, and verified
  a transposed signal with inline data shared the y scale and rotated in SVG.
- In Chromium with public data, inserted a second signal, changed its color
  independently and removed it without moving the shared domain. Screenshots
  matched byte for byte with direct JavaScript calls at hg38 chr11 positions
  5222000–5239000, 5226990–5227050 and 5286000–5294000. The narrow window
  showed bases and translation, the last window displayed peak calls. All
  five sources reported complete. Vite logged a ResizeObserver notification
  during rapid layout changes in both variants.
- After review, 5,278 Core tests and 57 Tracks tests passed, as did the three
  separate headless integration checks. The release checks report a minor
  bump. No Tracks files or application-specific registry ship in this PR.
