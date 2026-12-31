# Order-independent parameter lookup within a view

Implemented for [#1137](https://github.com/genome-spy/genome-spy/issues/1137) in
`a2730846d` and simplified in `733e18eab`.

## Outcome

Parameter expressions follow the nearest declaration in the
[data-parent scope chain](../../packages/core/docs/architecture/reactivity.md#scope-model).
In the issue’s example, `label` follows the child’s blue `accent` in either
order. Input controls retain their authored order. The choice of scope for
inherited encodings and shared scales remains separate
([#599](https://github.com/genome-spy/genome-spy/issues/599)).

The [Core patch note](../../.changeset/local-parameter-lookup.md) covers the
compatibility risk. A child expression that used its own name to read an
ancestor now forms a cycle. The
[parameter guide](../../docs/grammar/parameters.md#expressions) explains how to
name the parent input separately.

## Implementation decisions

- [View](../../packages/core/src/view/view.js) reserves local expressions before
  binding them. It propagates the need to wait for scales through local
  dependencies. Other expressions resolve before visibility determines the
  initial shared domains.
  [ParamStore](../../packages/core/src/paramRuntime/paramStore.js) handles
  recursive lookup and cycle detection, including unused declarations.
- [ViewParamRuntime](../../packages/core/src/paramRuntime/viewParamRuntime.js)
  uses the existing parameter kind to distinguish derived values from outer
  aliases. An alias writes to the ancestor and only checks `expr` for syntax.
- If parameter initialization fails before the factory receives the view, the
  constructor disposes its parameter scope. This releases subscriptions and
  writers without rolling back earlier writes to ancestor values.

## Verification

The Core suite passed before simplification. All 379 focused tests passed
afterward, covering both declaration orders, shadowing, diagnostics, temporal
parameters, visibility during zoom and cleanup after insertion failures and
removal. Core type checking, lint and release checks passed. In Chromium,
dragging the
[overview brush](../../examples/docs/grammar/parameters/two-way-linking.json)
selected an interval and zooming the detail view narrowed the same interval.
