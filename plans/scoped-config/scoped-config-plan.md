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

## Results and review

All four milestones are implemented. The tracks prototype stays local for
further iteration. Its two exported objects use the same style roles for
new and existing tracks. The editor exports their configurations together
with concrete values for editable settings. No generator changes were
necessary after the earlier switch to semantic roles.

The prerequisite merges each config array into one object. That matters for
axis precedence. Within one array a channel default wins over a general one,
while a nearer view can override an inherited channel setting. Named styles
remain separate from that merge. They resolve in the consuming view. Replacing
a list drops stale properties and avoids traversing shadowed cycles.

Independent review found three problems. The Vega-Lite family now explicitly
retains locus tick spacing when a host theme is supplied. Subtitle defaults
only fill missing properties when there is a subtitle. Internal grids for
surround sides and rotated plots ignore concat defaults. Regression tests
cover all three.

- Core and App type checks, lint, schemas, docs and release checks passed.
  The combined style branch passed 6,628 tests. Chromium rendered the
  three-panel composition and margin title examples. The style branch
  removes 171 net lines of production JavaScript relative to its prerequisite.
- The standalone layout change passed the grid and margin suites. Chromium
  rendered the divider and aligned margin examples. The only overlap when
  combining it with the prerequisite was the view type import in
  packages/core/src/spec/config.d.ts. Keep ConcatConfig, Step and ViewSize.
- All seven generated tracks examples passed schema validation. The local
  integration passed 54 focused tests, including a mixed chart with an
  independent track stack. Chromium reopened JSON from both editor layouts
  after a size change, a model color change and a twelfth track insertion.
  Both SVG exports reported zero warnings.

Keep list ordering in 1.x. Defer implicit mark and cell unification, stricter
name diagnostics and alias retirement to the v2.0 migration discussion in
[#892](https://github.com/genome-spy/genome-spy/issues/892) and
[#893](https://github.com/genome-spy/genome-spy/issues/893).
