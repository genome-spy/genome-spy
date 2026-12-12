# Public headless Core runtime

## Goal

Let a downstream Node test run a Core specification with representative data,
inspect transformed rows and scale state, and distinguish initialization errors
from failed sources. Use the same specification and public view capabilities as
a browser embed. SVG, GPU output, pointer input, and viewport-driven remote
lazy loading are outside this first contract.

## Architecture and scope

- Publish `createHeadless(spec, options)` from `@genome-spy/core/headless`.
  Accept a Core spec object, inline or named data, and an optional base URL
  for relative HTTP resources and imports. Node clients can read local files
  and pass their records as inline or named data.
- Build on `genomeSpy/headlessBootstrap.js` and the path in
  `view/embedTestUtils.js`. Reuse Core's normal root assembly, theme, view
  factory, and data-source configuration. Test-only defaults such as a
  preconfigured hg38 assembly stay with existing test callers.
- Give the caller the existing view, parameter, named dataset, scale and
  data-loading APIs plus explicit finalization. Use real view handles so
  `createDatumSearch` works without exposing the internal view or dataflow.
  Browser-specific mark operations remain available through `embed()`.
- Reuse the browser loading registry for initial and subsequent source outcomes.
  Reject structural or initialization errors with their original exception.
  Stop owned graph work and detach subscriptions on finalization.
- Vega's [View API](https://vega.github.io/vega/docs/api/view/) similarly
  separates headless execution from its DOM host and exposes disposal. GenomeSpy
  can reuse its own view and data APIs without adopting Vega's scenegraph.
- Removing the headless entry point would remove a host and its docs. Browser
  startup retains ownership of its DOM, rendering, and interaction resources.

## Milestones

1. **Initialize and inspect Core in Node.** Share root setup and expose the
   package entry point. Exercise the real path using a composed spec that maps
   a one-based variant, transforms its p-value, and reads the result and locus.
   Cover base URL resolution, failed source reporting, and disposal. Build and
   pack Core, then exercise the installed tarball from a separate Node project.
   Tentative commit: `feat(core): expose a headless runtime for spec tests`.
2. **Document downstream use.** Add a copyable Node test and route the public
   authoring skill to it alongside browser verification. Check the generated
   docs and run the release checks for a Core minor changeset.

## Verification

- All 4,646 Core tests passed. The new tests cover startup with a custom
  assembly, a relative import and TSV, a transformed score of eight, an
  exact one-base interval, parameter propagation, partial source failure,
  and cleanup.
- Core built and packed successfully. A separate Node project installed
  the tarball, ran the documentation example, and type-checked the export.
  The packed headless and browser entries both used the same local Manhattan
  TSV and returned a score of eight. Node verified the encoded interval and
  Chromium rendered and exported the points.
- The full documentation build, lint, and release checks passed. The new
  reference page appears in the generated plain-text index. The build again
  detected existing Project type-index drift, which is outside this change.

## Closeout

Both milestones are complete. Verification on the rebased branch covered the
headless tests, the Core TypeScript check with the lockfile dependencies, and
the GitHub build, unit tests, and Playground browser tests. Command-line
authoring is tracked in [#828](https://github.com/genome-spy/genome-spy/issues/828).
