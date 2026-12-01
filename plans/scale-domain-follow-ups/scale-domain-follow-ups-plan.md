# Simplify domain ownership after #790

## Discover sample IDs in App

Read `sample` from the main data subtree's bound unit views. Use the existing
readout's ordered nominal reduction so dictionary blocks, nested fields, logical
selections, and missing values retain their readout semantics. Merge distinct
IDs in view traversal and first-use order. Skip hidden, uninitialized, and
domain-inert contributors. Keep explicit identity and the one-time discovery at
subtree readiness.
[App sample discovery](../../packages/app/src/sampleView/sampleView.js#L958) ·
[Columnar domain read](../../packages/core/src/data/columnarReadout.js#L197)

Core treats `sample` as a field-only channel. Remove its registrations and type
exceptions in the scale system. A scale-sharing setting on a composed view
should not prevent discovery from its main sample tracks. Document that behavior
in the App release note. Keep `getDataDomain()` for actual scale inspection.

Verify a composed sample view with independent scales, repeated IDs, and hidden
or domain-inert tracks. Keep the existing provenance and explicit identity
tests. This uses the same published data for all renderers.

Completed in `6ae975733`. The 147 focused Core and App tests, App and Core type
checks, lint, and release policy passed. This includes an App patch note.

## Share configured domain binding across initialization and updates

`ScaleResolution` currently evaluates configured declarations for initial
display and again for reset. The live input binding prepares its own expression
references. Compile the configured declarations and references in one path and
pass the initial compilation into the first live binding. Keep declaration
evaluation available before range binding. Live rebinding and mutation preflight
may use newly compiled members and the current parameter scope.
[Configured domain binding](../../packages/core/src/scales/domainPlanner.js#L77)
·
[Scale initialization](../../packages/core/src/scales/scaleResolution.js#L1457)

Keep raw reset input, normalized display, loaded extent, and initial reference
as separate contracts. Keep data and viewport availability in the live data
binding. Vega's separation of domain inputs from scale application informs this
boundary. Core's existing runtime keeps ownership of navigation, linked brush
commands, and publication order. The change is internal.

Verify early and late initialization, direct and cross-scale dependencies,
dynamic reconfiguration, two-way selection, and the shared-index lifecycle case
with different reset and loaded extents. Check whether the implementation
removes duplicated evaluation without a second state owner or a new scheduler.

The 592 focused tests passed, including a live expression update followed by a
reset to the raw configured interval. Core scale inspection still supports
reading data domains before a live binding exists. This change removes 25 net
non-comment lines from Core runtime JavaScript.

Commit `refactor(core): share configured domain binding at startup`.
