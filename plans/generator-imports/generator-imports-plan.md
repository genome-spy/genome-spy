# Registered view generators

JSON authors need to invoke reusable, typed view builders without serving
versioned templates or putting library-specific marks into Core. An embedding
host ships compatible, trusted functions alongside Core. A spec can select
only registered names. Registration grants that capability to all specs
loaded by that instance, including URL imports. Generators must validate
their own inputs and return ordinary serializable views.

## Architecture and scope

Like Vega-Lite's [composite mark normalizers](https://github.com/vega/vega-lite/blob/main/src/compositemark/index.ts),
expand into existing grammar. Use per-instance imports because GenomeSpy
already scopes imported views and supports dynamic insertion. A global
registry would couple unrelated hosts. No new view type or renderer changes.

- Extend [ImportSpec](../../packages/core/src/spec/view.d.ts) with
  `{ import: { generator: "library.range", args: { ... }, transpose?: true } }`.
  Keep args inside the discriminator so a distribution can specialize its
  schema later. Omitted args supply an empty object. Only child import sites
  are eligible. The JSON schema knows the envelope, not each library.
- Browser and headless options accept a name-to-function record. Snapshot
  own entries per [ViewFactory](../../packages/core/src/view/viewFactory.js).
  Resolve synchronously where URL and template imports converge. Protect
  authored input and shared output from mutation by import overrides.
  Report unknown names, invalid output and thrown errors at the import.
- Reuse the existing import path for validation, transpose, named scopes,
  params, config, visibility, selectors, dataflow and disposal. Nested
  imports in generated containers work normally. Generators choose structure
  once. Params and scales handle subsequent changes. Relative URLs inherit
  the containing view's base. Preserve compact input for editing.
- Keep host-specific configs, async resolution, generator-specific schema,
  portable export and hub adapters outside this change. Avoid arbitrary
  JavaScript in JSON. Removing the feature should affect only the import
  variant, host options and resolution branch plus tests and docs.

## Delivery

1. `feat(core): resolve registered view generators at import sites`.
   Thread options through browser and headless startup. Exercise direct vs
   generated views, named siblings, live insertion, disposal, nested imports,
   container validation, per-host isolation and useful failures. Check strict
   TypeScript registration of a function taking required fields and validate
   the schema. Existing URL and template imports require no migration.
2. `docs(core): demonstrate registered generators in JSON views`.
   Explain host registration, trust, args and params with a runnable generic
   embed. Verify the browser path and document the release impact.

## Integration gate

In a separate worktree merge the Core branch into a local Tracks branch.
Keep all consumer code there. Compare a compact JSON stack with direct calls
for signals, intervals, peaks, genes, sequence and translation. Exercise
scoped controls, insertion/removal, shared scales, zoom, relative URLs and
eligible transposition with headless and Chromium checks. Use inline Tracks
configuration. Record limitations and verify the PR diff excludes Tracks.

## Plan review

Validate the object argument envelope, own registrations and one concrete
synchronous result using the existing view guards. Attach the authored
import location to callback and contract errors. Test failures through
headless initialization. Check the generated API and schema type links as
well as the grammar introduction. App already forwards embed options.

## Outcome

Implemented both milestones. The Core diff has a single import variant,
per-factory registration and a generic embedding example. All Tracks code
stays on a separate local integration branch. Existing specs need no changes.

The implementation review caught three problems. Live insertion now retains
source locations when requested. A generator at the root fails before the
callback runs. A rejected Promise from an accidental async callback no longer
leaks an unhandled rejection. The tests cover these paths.

See the [verification journal](journal.md) for the comparison with direct
calls. Generator-specific schemas, async work, named configurations and
portable expansion remain separate proposals.
