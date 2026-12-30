# WebGPU Renderer (package notes)

GenomeSpy Core (`@genome-spy/core`) drives development of this low-level WebGPU
renderer. A concrete use case from another consumer can justify a rendering
feature even when Core has no immediate need for it. Keep public APIs,
documentation, and examples usable without Core. For Core-driven features, use
the planned integration to define acceptance criteria and validate the renderer
API before exposing it through Core's adapter and visualization grammar.

**Prefer tree-shakeable features.** Consumers who omit an optional feature
should pay little or no cost in bundle size, initialization time, GPU memory, or
rendering performance. Prefer explicit imports, as with marks and scales. Keep
optional shader code, assets, and dependencies with the feature and avoid
registries that pull every implementation into the bundle. Even when bundlers
can remove a feature, weigh its value against the complexity it adds to the
shared API and rendering paths.

This package is unpublished work in progress. The experimental Core WebGPU
adapter is its sole consumer. Large refactors are welcome; the API can be broken
freely and old hooks should be removed instead of preserved for compatibility.

Treat Core integration as design feedback. If the API causes awkward adapter
workarounds, unclear ownership, unnecessary allocation, or prevents useful
optimization, state the shortcoming explicitly and propose or implement a
better renderer contract. Do not contort Core merely to preserve the current
API. Keep improvements generic: the renderer must not import Core types or
reproduce Core's visualization grammar.

The renderer is still exploratory: there are guiding goals but the exact
implementation is open to iteration. Prioritize a clear, extensible
architecture while keeping render-time hot paths minimal and optimized.

## Documentation

Keep `README.md` focused on the rendering model and one getting-started example.
Add prose there only when a new reader needs it to understand the model or draw
their first mark. Use `write-genomespy-docs` for package documentation.

- Explain integration workflows in the [package guides](docs/).
- Document individual options, defaults, and observable mark behavior in the
  API types. Use Storybook for runnable examples.
- Keep verification and delivery notes in PRs and Changesets.

## Coding style & conventions

Follow the monorepo-wide conventions in `AGENTS.md`.

## Architecture touchpoints

- Scale system:
  - Definitions live in `src/marks/scales/defs/*` and export `ScaleDef`
    metadata plus a WGSL snippet.
  - Public scale factories live in `src/scales/*`; renderer internals consume
    the attached definitions directly without a production registry.
  - Validation/normalization lives in `src/marks/scales/scaleValidation.js`,
    `src/marks/scales/scaleStops.js`, and `src/marks/scales/ordinalDomain.js`.
  - WGSL assembly happens in `src/marks/scales/scaleWgsl.js` with shared
    helpers in `src/wgsl/scaleCommon.wgsl.js`.
  - Codegen/emit helpers live in `src/marks/scales/scalePipeline.js`,
    `src/marks/scales/scaleCodegen.js`, and `src/marks/scales/scaleEmitUtils.js`.
- Shader building:
  - `src/marks/shaders/markShaderBuilder.js` stitches scale WGSL, accessors,
    buffers, and mark code.
  - `src/marks/shaders/channelAnalysis.js` and `channelIR.js` drive channel and
    scale wiring.
- Program/resource layer:
  - `src/marks/programs/internal` contains `BaseProgram` plus
    `pipelineBuilder.js`, `bindGroupBuilder.js`, `channelConfigResolver.js`,
    `scaleResources.js`, `selectionResources.js`, `seriesBuffers.js`, and
    `packedSeriesLayout.js`.
- Packed series:
  - Mixed f32/u32/i32 channels share one word storage buffer. Preserve exact
    bits and source-array alias deduplication across updates.

## Testing

- Types: `npm -w @genome-spy/webgpu-renderer run test:tsc`
- Unit tests: `npx vitest --run --config vitest.config.js --root packages/webgpu-renderer`
- Lint: `npx eslint packages/webgpu-renderer/`
- GPU tests (Playwright): `npm -w @genome-spy/webgpu-renderer run test:gpu`
- Tree-shaking: `npm -w @genome-spy/webgpu-renderer run test:bundle`. Run when
  adding substantial optional features or changing import boundaries. Extend the
  fixtures when existing bundles do not cover the new dependency.

## Storybook examples

- Treat Storybook as an executable showcase of the renderer's key public
  features. A substantial visual API or rendering capability should add or
  update a focused story unless an existing story already demonstrates it
  clearly.
- Keep stories renderer-generic. Use typed arrays, renderer handles, draw
  commands, viewports, and clips directly; do not import Core types or reproduce
  GenomeSpy grammar, views, facets, or interaction modes.
- Prefer stories that show realistic composition, retained updates, reuse, and
  cleanup over isolated static output. Add controls when they materially expose
  dynamic behavior or edge cases.
- Reuse the scene runner and example modules under `stories/` and `examples/`.
  Stories complement unit and GPU tests; they do not replace behavioral
  assertions.
- Build Storybook when adding or changing stories:
  `npm -w @genome-spy/webgpu-renderer run build-storybook`.

## Work tracking

Use issues and PRs for ongoing work, and scoped temporary plans when required by
`plan-genomespy-change`. Do not recreate `MIGRATION_PLAN.md` or another
package-wide progress journal; it duplicates those sources and creates unrelated
conflicts.
