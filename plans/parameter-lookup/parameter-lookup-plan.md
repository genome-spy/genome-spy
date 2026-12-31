# Order-independent parameter lookup within a view

Core 1.x fix for [#1137](https://github.com/genome-spy/genome-spy/issues/1137),
based on `9ea105ff1`.

## Contract and compatibility

Resolve an expression parameter against the nearest declaration in its
[data-parent scope chain](../../packages/core/docs/architecture/reactivity.md#scope-model).
Every local value or derived binding shadows its ancestors throughout the list.
In the issue's panel, `label` starts blue and follows only the child's `accent`,
even when `label` comes first. Keep control order as authored.

This corrects silent ancestor capture. An external spec that used
`{ "name": "accent", "expr": "accent" }` to read a parent now has a cycle.
Rename the parent input to `baseAccent` and reference it explicitly. The issue's
scan found no affected repository examples. It cannot rule out external use.

Keep the scope chosen for inherited encodings and shared scales
([#599](https://github.com/genome-spy/genome-spy/issues/599)). Leave theme
defaults, public types, imperative single-parameter registration, App
persistence and renderer code alone. Preserve the existing eager alias behavior
for `push: "outer"`. The child owns the writer and the ancestor owns the value.
Continue parsing an accompanying `expr` for syntax errors, but never bind or
evaluate it, even if it mentions a scale. This consistently applies the eager
behavior to cases that previously entered the deferred path. Consider rejecting
the combination separately for v2.

## Implementation

Implemented in `a2730846d`.

1. In [View](../../packages/core/src/view/view.js), retain the existing setup of
   transform outputs, implicit sizes and the combined authored and generated
   parameter list. Register in list order so
   [input bindings](../../packages/core/src/utils/inputBinding.js) see the same
   configuration order. Register values, selections, rulers and outer aliases
   eagerly. Reserve each local expression through
   [ViewParamRuntime.registerParam](../../packages/core/src/paramRuntime/viewParamRuntime.js)
   with `defer: true`. Keep duplicate and shape checks there. In
   `hasLocalParam()`, exclude outer aliases from the test for an expression
   declaration. Otherwise the alias config alone makes `findRuntimeForParam()`
   stop in the child, where there is no value ref. This also causes
   `isPendingParam()` to delay visibility. Retain the authored configuration and
   setter for interactions.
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
   and before returning. Both the factory and
   [dynamic insertion](../../packages/core/src/view/containerMutationHelper.js)
   enter their cleanup blocks after construction. Use the runtime's existing
   `dispose()` on early failure. Avoid dispatching subclass methods on a
   partially constructed view. Preserve subtree disposal for later failures and
   removal. Keep the
   [shared output ownership rules](../../packages/core/src/data/flowOutput.push.test.js)
   intact. A transform producer and its owner must be inserted together.

## Acceptance criteria

Use headless views for observable behavior and focused runtime tests for
lifecycle details.

- Exercise both orders with and without a parent. Update each input separately.
  Include a forward chain and a local value shadowing a pending ancestor. Reject
  duplicates, unknown names, self-reference and mutual cycles even without a
  mark reading the result.
- Assert the first shared domain includes a view whose visibility follows a
  forward chain. Check a reversed chain ending in `domain('x')` across a parent
  and child at startup and after zoom. Check synchronous initial values and
  subsequent timing for debounced and transitioned expressions.
- Check bound control order and selection identity. Exercise linked brushing in
  [two-way-linking.json](../../examples/docs/grammar/parameters/two-way-linking.json).
- For an alias with a valid scale expression, check that the child reads the
  parent's ref, a derived reader follows updates in both directions and initial
  visibility sees the ancestor value immediately. A malformed expression must
  still report its source location.
- Insert a child with a parameter writer, an expression subscribed to a live
  ancestor and a later unused cycle. Check that failure releases subscriptions
  and writer registrations. Repeat after successful insertion and removal.
  Verify writer cleanup directly using the existing
  [runtime test](../../packages/core/src/paramRuntime/viewParamRuntime.output.test.js)
  with an open owner. A replacement writer alone cannot prove cleanup because
  multiple writers can coexist.
- Update the [parameter guide](../../docs/grammar/parameters.md#expressions)
  with lookup and migration examples. Include a Core patch changeset describing
  shadowing and the self-cycle case. Confirm the v1.x classification against any
  evidence of supported order-dependent usage before release.
- Run the affected Vitest suites with `--reporter=agent`, Core type checking,
  lint and the applicable documentation and changeset checks.

Limit new cleanup to demonstrated leaks during parameter initialization. No
general rollback of writes to ancestor values is proposed.

## Verification and compatibility decision

Core's existing visibility test relied on declaration order to bind a child
expression to an ancestor. Moving that expression to the parent preserves the
test's purpose of validating layout dependencies in their defining scope. The
[visibility tests](../../packages/core/src/genomeSpy/viewDataInit.test.js) also
cover a local expression shadowing a pending ancestor and forward references
across zoom changes. No public guide promises sequential lookup. The
[patch note](../../.changeset/local-parameter-lookup.md) explains the migration
for external specifications.

The Core source suite passed (4,991 tests). The three affected suites passed
again after final test edits, including an additional alias syntax error case.
Core type checking, lint, guide JSON validation and both release checks passed.
In Chromium, dragging the overview brush in the two-way linking example selected
an interval and zooming the detail view narrowed the same interval.

Independent implementation review found no blocking issues. The
[outer alias guide](../../docs/grammar/parameters.md#pushing-parameters-to-an-outer-scope)
now clarifies that `expr` on an alias is checked for syntax and ignored for
evaluation.
