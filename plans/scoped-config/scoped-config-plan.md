# Compose configurations and named styles

[Issue #1087](https://github.com/genome-spy/genome-spy/issues/1087) and the
[tracks prototype](https://github.com/genome-spy/genome-spy/pull/909) need
reusable defaults that can travel with a JSON spec and affect only one stack.

## Contract and ownership

Keep built-in theme selection at the root and preserve host theme behavior.
A package exports ordinary configuration objects. A config array is shorthand
for a single deeply merged object in that scope. Merge left to right with
Core's mergeConfigScopes. Replace arrays and preserve expression identity.
An import site precedes the imported root. Separate ancestor and descendant
views remain separate scopes. Do not add a registry, custom theme lookup,
public merge helper, selectors or runtime theme switching.

After configuration is assembled, resolve styles where used. Follow the
[ordered mark style precedent](https://github.com/vega/vega-lite/blob/main/src/mark.ts#L554-L558).
A replacement reference on the same named style or config bucket supersedes
the previous reference before expansion. Keep direct properties and distinct
buckets. Respect guide resets and explicit consumer properties. Avoid baking
internal size and color defaults into authored settings. Keep the existing
built-in theme behavior for axes, including locus ticks.

## Milestones

1. `feat(core): compose scoped config arrays and size plots through styles`
   revises #1111. Normalize arrays at view and import boundaries. Keep explicit
   dimensions above named styles, then normal view defaults. Verify nested
   scope isolation, import order, reactive sizing and schema examples.
2. `fix(core): resolve only active style references in each bucket`
   revises #1112. Check switched presets, shadowed cycles, deep resets,
   measurement, mixed quantitative and ordinal axes and title fallbacks.
3. `feat(core): configure concat spacing and separators by scope` targets
   master independently. GridView reads concat defaults for authored concats.
   Keep separator styling in the ordinary mark path. Explicit local spacing
   and separator overrides win. Preserve aligned margin behavior from #1109,
   isolated siblings and chrome. Verify SVG geometry and scoped overrides.
4. `refactor(tracks): compose track defaults at the stack` stays local.
   Supply plain base and grid configs and update docs, generator examples,
   editor and JSON export together. Verify inherited widths, reactive label
   sizes, gene colors, inserted views and portable output. Compare the same
   stack alongside an unrelated chart.

Each Core change includes docs, release notes, focused tests and checks
against its actual base. Keep temporary records out of the PR diffs. Defer
implicit-style unification, stricter name diagnostics and alias removal to
v2.0. Preserve the documented left-to-right list order now.

## Review decisions

Normalize each import operand independently. Replacing a reference list
(including with an empty list) supersedes only that bucket. A guide's null
reset continues to block earlier references across buckets and scopes.
Keep ordinary properties in their original order. Check that the selected
preset can reference a shared definition from the consuming view.
