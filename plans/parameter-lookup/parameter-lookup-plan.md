# Order-independent parameter lookup within a view

Proposed Core 1.x fix for
[#1137](https://github.com/genome-spy/genome-spy/issues/1137), based on
`9ea105ff1`.

## Contract and compatibility

Resolve an expression parameter against the nearest declaration in its
[data-parent scope chain](../../packages/core/docs/architecture/reactivity.md#scope-model).
Every local declaration shadows its ancestors throughout the list. In the
issue's panel, `label` starts blue and follows only the child's `accent`, even
when `label` comes first. Keep control order as authored.

This corrects silent ancestor capture. An external spec that used
`{ "name": "accent", "expr": "accent" }` to read a parent now has a cycle.
Rename the parent input to `baseAccent` and reference it explicitly. The issue's
scan found no affected repository examples. It cannot rule out external use.

Keep the scope chosen for inherited encodings and shared scales
([#599](https://github.com/genome-spy/genome-spy/issues/599)). Leave theme
defaults, public types, imperative single-parameter registration, App
persistence and renderer code alone. Preserve the existing eager alias behavior
for `push: "outer"`, including ignoring an accompanying `expr`. Reserving that
expression locally can make the alias find itself. Consider stricter validation
separately for v2.

## One implementation milestone

Tentative commit:
`fix(core): resolve parameter expressions independently of declaration order`

1. In [View](../../packages/core/src/view/view.js), retain the existing setup of
   transform outputs, implicit sizes and the combined authored and generated
   parameter list. Register in list order so
   [input bindings](../../packages/core/src/utils/inputBinding.js) see the same
   configuration order. Register values, selections, rulers and outer aliases
   eagerly. Reserve each local expression through
   [ViewParamRuntime.registerParam](../../packages/core/src/paramRuntime/viewParamRuntime.js)
   with `defer: true`. Keep duplicate and shape checks there.
2. Determine which reserved names must wait for scales. Analyze each expression
   once for scheduling, retaining its source location. Seed a worklist with
   scale-helper users and expressions reading pending inputs outside the local
   expression set. For local expression dependencies record the reverse edges
   from input to consumers. Propagate the wait flag to each consumer once. A
   reserved local name always wins over a pending ancestor. Checking
   `isPendingParam` indiscriminately would delay every forward chain. Keep these
   temporary collections local to construction.
3. Force every remaining local expression with `getValue` before visibility can
   affect data loading and shared domains. Queue the waiting names for
   `configurePostScaleParams()`, preserving its data-ready and temporal
   initialization behavior. Force even unused expressions in their assigned
   phase.
   [ParamStore.resolve](../../packages/core/src/paramRuntime/paramStore.js)
   already initializes dependencies recursively and diagnoses cycles. Keep
   binding, unknown-name diagnostics and subsequent propagation in the runtime.
   Sorting declarations would disturb controls. Delaying everything until scales
   exist could exclude visible data from initial domains.
4. Check failure ownership during dynamic insertion.
   [ViewFactory](../../packages/core/src/view/viewFactory.js) can dispose a
   returned view, but a constructor can throw after registering an outer writer
   and before returning. Exercise that path and dispose the new parameter scope
   on registration or initialization failure if the caller cannot reach it.
   Preserve normal subtree disposal for later failures and removal.

## Acceptance and delivery

Extend existing Core Vitest coverage, using headless views for observable
behavior and focused runtime tests for lifecycle details.

- Exercise both orders with and without a parent. Update each input separately.
  Include a forward chain and a local value shadowing a pending ancestor. Reject
  duplicates, unknown names, self-reference and mutual cycles even without a
  mark reading the result.
- Assert the first shared domain includes a view whose visibility follows a
  forward chain. Check a reversed chain ending in `domain('x')` across a parent
  and child at startup and after zoom. Check synchronous initial values and
  subsequent timing for debounced and transitioned expressions.
- Check bound control order, writable aliases including the ignored expression,
  and selection identity. Exercise linked brushing in
  [two-way-linking.json](../../examples/docs/grammar/parameters/two-way-linking.json).
  After failed insertion and successful removal, verify no stale subscriptions
  or outer writers survive and a replacement child works.
- Update the [parameter guide](../../docs/grammar/parameters.md) with lookup and
  migration examples. Include a Core patch changeset describing shadowing and
  the self-cycle case. Confirm the v1.x classification against any evidence of
  supported order-dependent usage before release.
- Run the affected Vitest suites with `--reporter=agent`, Core type checking,
  lint and the applicable documentation and changeset checks.

The open implementation question is whether existing insertion cleanup covers
all early failures. Limit any new cleanup to the demonstrated ownership gap.
