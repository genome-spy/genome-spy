# GenomeSpy

GenomeSpy is a high-performance, browser-based visual analytics toolkit for
genomic data. The monorepo contains the WebGL-based declarative visualization
core, the Lit/Redux cohort-analysis application, integrations and examples, and
an early browser-side LLM agent with a thin Python relay.

The [v2.0 milestone](https://github.com/genome-spy/genome-spy/milestone/5)
focuses on modernizing the architecture and making the visualization schema
and APIs more consistent and composable, including through breaking changes.

## Instruction and architecture routing

- Before editing a package, read the nearest descendant `AGENTS.md` files for
  the target paths. Codex sessions started at the repository root do not load
  descendant instructions automatically.
- Start architectural work at `ARCHITECTURE.md`, then read only the linked
  subsystem documents relevant to the change.
- Repository workflows live in `.agents/skills/` and should be used when their
  descriptions match the task.

## Project map and stack

- `packages/core`: ESNext JavaScript with JSDoc, TypeScript specification types,
  JSON Schema generation, WebGL2, and twgl.js. State lives primarily in the view
  hierarchy. Views bind to the columnar dataflow graph through
  `ColumnarViewBinding`. Scales are coordinated by `ScaleResolution`, and
  reactive parameters use `ViewParamRuntime`/`ParamRuntime`.
  Its declarative grammar is strongly inspired by Vega and Vega-Lite.
- `packages/app`: GenomeSpy Core embedded in a Lit UI, with Redux Toolkit and
  provenance-aware interactions. Use FontAwesome and the project's own CSS;
  there is no external CSS framework or component library.
- `packages/app-agent`: Browser-side agent plugin and chat UI. Its Python relay
  is under `packages/app-agent/server/`.
- npm workspaces runs package tasks. Changesets calculates release versions and
  notes and publishes reviewed versions through GitHub Actions trusted publishing.

## Workflow expectations

- For every PR, use `plan-genomespy-change` to check architectural fit before
  implementation or design revisions, and `prepare-genomespy-change` before
  preparing the PR. Routine edits need a brief check. Substantial features need
  a written plan under `plans/`. Follow the planning skill's review rules. Do
  not infer permission to edit from a question or review request.
- For large projects or substantial experiments, keep a
  [journal](.agents/skills/plan-genomespy-change/SKILL.md#keep-a-project-journal)
  of decisions, results and out-of-scope findings, especially workarounds.
- When reviewing a change that adds or widens a feature boundary, apply the
  [deletability check](.agents/skills/plan-genomespy-change/SKILL.md#review-for-deletability).
- When reviewing a change or PR, include any documentation it affects. Follow the
  [documentation review guidance](.agents/skills/write-genomespy-docs/SKILL.md#review-in-context)
  to assess accuracy, placement and flow in the surrounding text.
- For localized fixes that preserve public APIs, ownership, and architecture,
  make the smallest coherent change and extend existing regression coverage.
  Existing discussion can satisfy the architectural check; do not create plans,
  architecture notes, custom validation harnesses, or benchmarks by default.
  Apply this scope when interpreting repository skills; their procedures are
  not cumulative checklists.
- Consider `docs/` for user-visible Core or App features. Refactors usually do
  not require documentation changes.
- For refactors and simplification, measure relevant size before and after with
  `wc -l`, `git diff --stat`, or focused counts. Added code is a signal to
  re-check whether the result is actually simpler; accept growth only when it
  clearly improves correctness, readability, or maintainability.
- Prefer deleting duplicate paths and simplifying control flow over introducing
  abstractions. Do not replace straightforward code with a larger structure
  without a clear tradeoff.
- Avoid narrow ad hoc pattern detectors. When behavior depends on properties
  that operations can declare, compose those guarantees instead of matching
  specific names, sequences, or positions. A broad pattern is appropriate when a
  shared invariant explains why it works. A benchmark win alone cannot justify a
  special case.
- When editing shared example specs under `examples/`, follow
  `examples/README.md`.

## Testing

- Use Vitest for JavaScript/TypeScript tests and keep `.test.` files next to the
  code they cover. Add a short comment for non-obvious setup or intent.
- Do not use TDD for trivial copy or presentation-only changes. Apply the small
  edit directly and use the lightest relevant verification.
- Permanent tests should verify behavior, contracts, dataflow, layout semantics,
  or user-visible output rather than repeat the implementation.
- Match the test level to the contract. For behavior spanning components, prefer
  a focused headless subsystem test that exercises the real path from a spec or
  public API to collector data, scale state, layout, or rendered SVG. Keep
  isolated unit tests for algorithms, scheduling, and failure boundaries that
  broader tests cannot verify precisely. Use browser tests for DOM, renderer,
  and input behavior that headless tests cannot cover.
- Prefer representative assertions. Exhaustive configuration or generated-shape
  assertions are appropriate only when the full shape is an intentional
  compatibility contract. Each additional test should protect a distinct failure
  mode or contract. Multiple affected renderers do not automatically justify a
  configuration matrix.
- As part of feature and refactor work, review the related tests without waiting
  for a separate request. Simplify, combine, or delete cases that duplicate the
  implementation, over-specify internal details, or no longer protect meaningful
  behavior. Preserve coverage of the relevant contracts and regression risks;
  do not aim for a fixed number of tests. Remove overlapping lower-level
  assertions when a broader test covers the same contract.
- Temporary implementation-detail tests are acceptable while debugging, but
  delete or rewrite them before finishing. After refactors, remove tests for
  temporary compatibility paths unless the behavior remains a public contract.
- During iteration, run the narrowest relevant suite and use Vitest's `agent`
  reporter to keep successful output compact. Run the full suite only when the
  scope or risk warrants it. Once relevant tests and applicable static and
  release checks pass, stop. Expand validation only for a concrete unresolved
  concern; repeat checks only after relevant changes or failures.
- Use the `test-genomespy-views` skill for generated specs, layout snapshots,
  or rendered hierarchy inspection.

Common checks from the repository root:

- Focused suite: `npx vitest run <test-file> --reporter=agent`
- Full unit suite: `npm test -- --reporter=agent`
- Workspace TypeScript checks: `npm --workspaces run test:tsc --if-present`
- Lint: `npm run lint`

## Project and code guidelines

- Use type hints in every language that supports them. JavaScript and TypeScript
  use JSDoc annotations.
- Class members without a clear initializer need an explicit JSDoc type; members
  with a clear initializer may rely on inference. Put a blank line between
  adjacent JSDoc-annotated members, except before the first member in a block.
- When removing a function or class, remove its JSDoc block too.
- Formatting is defined by `.editorconfig` and Prettier: JavaScript and WGSL use
  four spaces, JSON uses two, and indentation uses spaces rather than tabs.
- Use blank lines to separate logical blocks within functions, such as setup,
  validation, computation, subscription wiring, and publication. Keep closely
  related statements together; do not rely on comments alone to structure dense code.
- Use modern ESNext syntax. Prefer `const` unless reassignment is necessary and
  use `Array.from` instead of spread when converting a `NodeList` to an array.
- Prefer offensive over defensive code: rely on types, validate at boundaries,
  fail fast on unexpected input, and avoid unnecessary null checks, optional
  chaining, and silent fallbacks.
- Prefer correctness within a deliberately limited contract over supporting
  every conceivable combination of features. Before adding machinery to handle
  an edge case, identify a concrete use case and consider whether a simpler,
  explicitly documented restriction would be preferable. Reject unsupported
  combinations clearly. Preserve established public contracts unless a
  compatibility change is intentional.
- Before adding recovery, rollback, retries, or reentrancy support, identify the
  supported caller or user-visible requirement that needs it. A hypothetical
  failure or a test introduced with the machinery is not sufficient justification.
  Prefer rejecting unsupported operations at a clear boundary over supporting
  arbitrary partial states. Preserve cleanup and handling of expected lifecycle
  events such as loading, cancellation, and disposal.
- Prefer an explicit `else` when both branches are similarly likely. Branches on
  enums must cover every case and fail loudly on unknown values.
- Prefer explicit contracts over implicit behavior, such as requiring domains
  for ordinal and band scales.
- Use readable concatenation for two simple string parts and template literals
  when combining more than two elements.
- Avoid optional or nullable state unless it has clear semantics.
- Use JSDoc to record non-obvious intent. Keep one source of truth and derive
  secondary views through helpers.
- Use `Map` or `WeakMap` when identity matters; prefer an empty map over an
  optional map.
- Classes use `PascalCase`, files use `camelCase`, and related types share a
  naming stem.
- Prefer iterator helpers such as `map`, `filter`, and `flatMap` directly on
  iterables instead of converting them to arrays first.

## Documentation and change delivery

- Every user-visible change needs a committed `.changeset/*.md` fragment. Use
  the `write-genomespy-changeset` skill when implementing a feature, fix, or
  compatibility change and before preparing a PR or a direct commit to
  `master`/`main`. Assess the whole PR or the exact individual commit; commit
  types alone do not determine release impact. Update an existing fragment for
  the same unreleased change. Contributions with no release impact need no
  fragment. See `.changeset/README.md` and the release workflow in
  `CONTRIBUTING.md`.
- Use the `write-genomespy-docs` skill for user-facing docs, specification JSDoc,
  schema macros, or docs builds.
- Use the `debug-genomespy-web` skill for browser reproduction and UI smoke
  testing.
- For GitHub reads and writes, including PRs, reviews, comments, and issues,
  prefer the connected GitHub MCP tools. Use the `gh` CLI only when the
  connector does not support the required operation or context.
- Before posting or updating agent-authored PR titles, descriptions, reviews,
  or comments, use [write-clear-pr-text](.agents/skills/write-clear-pr-text/SKILL.md).
  This includes inline review replies and recording comments. Check the final
  wording before posting; do not publish a draft first and simplify it afterward.
- When preparing a [first-time contributor's PR](CONTRIBUTING.md#first-time-contributors),
  ask what brought them to GenomeSpy and why they chose this change unless
  they have already told you. Include their answer in a sentence or two at the
  end of the PR description, before any agent attribution footer. Never invent
  personal motivation or infer it from the issue, code, or repository.
- For agent-authored or materially rewritten GitHub issue or PR bodies, reviews,
  and comments, append
  `_Posted by <agent name> (AI agent) at the user's request._`, replacing
  `<agent name>` with the actual agent identity, such as `Codex` or `Claude`.
  Do not append attribution to issue or PR titles. Omit the footer only when
  posting the user's wording verbatim, and never present agent-authored text as
  if the user wrote it.
- Follow `plan-genomespy-change` to reconcile and retire any project records.
  Summarize findings in the PR and link the supporting material.
- Use `prepare-genomespy-change` when writing commits, commit messages, PR
  titles, or PR notes. It defines Conventional Commit conventions and message
  formatting.
