# Row dependencies in Core

Plan for [#920](https://github.com/genome-spy/genome-spy/issues/920). One Core
PR should make the expression compiler, encoders and worker planner agree on
when evaluation needs the current row and which columns to keep.

## Why this matters

Suppose every row has a `_score` field. The expression
`"_score" in datum ? 1 : 0` returns 1 for every row and 0 for the empty object
used by the
[SVG attribute encoder](../../packages/core/src/rendering/svg/svgAttributes.js).
[Accessor construction](../../packages/core/src/encoder/accessor.js) currently
sees an empty `fields` array and lets SVG assign 0 to the whole group. Inferred
[scale domains](../../packages/core/src/data/columnarReadout.js) can make the
same mistake.

[Vega's code generator](https://github.com/vega/vega/blob/main/packages/vega-expression/src/codegen.js)
records member expressions. A bare `datum` contributes no field and a computed
key can yield generated code in the field list.
[#921](https://github.com/genome-spy/genome-spy/pull/921) already added
`datumRoots` to the
[compiler's existing traversal](../../packages/core/src/utils/expression.js) and
conservatively plans terminal worker replies. Finish that work at binding time.
Keep Vega's `fields` for consumers such as tooltip labels.

## Contract

Use the same required `datumRoots: ReadonlySet<string> | "*"` on compiled
expressions and [accessors](../../packages/core/src/types/encoder.d.ts). An
empty set means evaluation can proceed without a row. A nonempty set contains
literal top-level column names. `"*"` means any column may be read and dominates
a union. An unknown reader requires the full row.

| Input                                    | Current row            | Other dependency                      |
| ---------------------------------------- | ---------------------- | ------------------------------------- |
| Literal                                  | None                   | None                                  |
| `minimumScore * 2`                       | None                   | Scoped parameter                      |
| `domain("x")[0]`                         | None                   | Scale domain                          |
| Field path `a.b`                         | `a`                    | None                                  |
| `datum["a.b"]`                           | One column named `a.b` | None                                  |
| `datum.record[key]`                      | `record`               | Parameter `key`                       |
| `datum[key]`                             | Whole row              | Parameter `key`                       |
| `isObject(datum)` or `"_score" in datum` | Whole row              | None                                  |
| `selected.datum._score`                  | None                   | Selection holding the original record |

### File boundaries

Expect tabular rows with consistent top-level fields within each input file.
Optional values can be null or undefined.
[Multiple files](../../docs/grammar/data/eager/loading-and-parsing.md#loading-multiple-files)
can contribute different columns. A file can span several blocks.
[`regexFold`](../../packages/core/src/data/columnar/transforms/regexFold.js)
discovers the sample layout per file. When the only differences are sample
columns ending in `.AF`, folding them into `sample` and `VAF` gives every row
the same shape. Other columns can still differ if the transform retains them.

Preserve [existing validation](../../docs/grammar/expressions.md) and the
distinction between absent and present-but-undefined fields. Neither the first
row nor the first file proves that a field exists throughout a view. Defer
stricter ingestion checks, changes to sparse storage and any optimization of
presence tests. This work needs no schema inference pass.

## Milestones

### 1. Make row-independent evaluation safe

- [x] Populate roots for literals,
      [constant expression refs](../../packages/core/src/paramRuntime/exprRef.js)
      and direct fields, including quantitative wrappers. Use the root from the
      [parsed field path](../../packages/core/src/utils/field.js). Pass compiler
      roots through unchanged. Keep static field checks even when another read
      makes the result `"*"`.
- [x] Derive `accessor.constant` solely from the empty set. Keep conditional
      encoders row-dependent even if their branch values are literals. Preserve
      [parameter and scale subscriptions](../../packages/core/src/paramRuntime/expressionRef.js).
      Row independence says nothing about lifetime stability or purity. Assign
      the source key when binding the accessor so equality and domain
      deduplication can use it without inspecting the definition again.
- [x] Apply the same rule to the existing `datum` and `value` expression guard.
      Previously overlooked whole-row reads will now fail there. Document how to
      use a channel-level [`expr`](../../docs/grammar/mark/index.md#expression)
      instead, with `scale: null` for an unscaled value. Include the corrected
      rendering and validation in a Core changeset when implementing.
- [x] In Core's
      [WebGPU adapter](../../packages/core/src/rendering/webgpu/webGpuMarkAdapter.js),
      let `canPrepare` trust constant encoders and drop its `data` argument.
      Evaluate constants directly without reading a first row. Use the encoder
      for scaled results and the accessor for raw channel inputs. In
      [mark data](../../packages/core/src/rendering/webgpu/webGpuMarkData.js),
      handle `accessor.constant` before binding a column expression. Only
      nonconstant expression definitions need column compilation. Remove the
      duplicate decision and the
      [column compiler's](../../packages/core/src/data/columnar/expressions/compile.js)
      `readsDatum` result once unused. Retain column lowering, materialization
      and live parameter binding for row expressions. Keep renderer APIs
      unchanged.

Extend [accessor tests](../../packages/core/src/encoder/accessor.test.js) for
the guard and parameter updates. In a headless rect view with a dense `_score`
column, check that the presence test gives SVG fill opacity 1 with
`scale: null`. Use a scaled channel to check that its inferred domain includes
the observed value. Verify that a missing static root in a mixed expression
still reports its authored location. Reuse
[compiler coverage](../../packages/core/src/utils/expression.test.js) for
literal, dynamic and selection property names.

Proposed commit
`fix(core): evaluate whole-row encoding expressions with the current record`.

### 2. Collect bound mark inputs once for worker planning

- [x] Add a `getMarkDatumRoots(mark)` helper beside
      [Mark](../../packages/core/src/marks/mark.js). After selection binding,
      union the current encoder branches, including fallbacks and nonvisual
      inputs created for field projections used only by `order`. Include
      required record identity. Avoid walking authored predicates or caching a
      second copy of the binding. Return `"*"` for uninitialized and raster
      marks.
- [x] Have the same helper include
      [configured tooltip accessors](../../packages/core/src/tooltip/configuredTooltipRows.js)
      when planning a projection. Limit error handling to lazy tooltip binding.
      A failed binding forces a full reply and leaves the diagnostic for first
      hover. Keep the helper out of the mark's rendering path.
- [x] Delete accessor inference from
      [worker field requirements](../../packages/core/src/data/worker/fieldRequirements.js).
      Combine the helper's result with facet paths, domain roots, index paths
      and [public fields](../../packages/core/src/data/copyDatum.js). Preserve
      [the union across readers](../../packages/core/src/data/worker/placement.js)
      and each view's own public projection. Default replies stay full.
- [x] Preserve the full internal record for producers of record-based point
      selections, including inherited selections and writes by key. A hidden
      reader may inspect the original record after the source window changes.
      Keep
      [selection copies](../../packages/core/src/selection/selectionRecords.js)
      scoped to the producing view's public fields.

Extend the
[worker requirements tests](../../packages/core/src/data/worker/fieldRequirements.test.js)
by making the opacity expression conditional on the brush, with a literal
fallback. Start with the branch inactive, keep the separate `order` projection
and activate the brush after planning. Verify that both private inputs are
available internally and remain absent from public records. Preserve coverage of
first-hover errors. Reuse the
[worker selection and soft-clip tests](../../packages/core/src/data/worker/tableWorker.test.js)
for replacement, picking and sibling isolation. Check that the selected score
survives internally while public selection data exposes only the key. There is
no new public option or migration in this step.

Proposed commit
`refactor(core): use bound mark dependencies for worker projections`.

## Integration and acceptance

- [x] Exercise the short-variant workflow with two synthetic TSVs in a
      [headless view](../../packages/core/src/data/worker/eagerSources.test.js).
      Give both a `FILTER` column, one file `A.AF` and `B.AF`, the other `C.AF`.
      In a main-thread parent, compute `passesFilter` and fold the `.AF` columns
      into `sample` and `VAF`, following the
      [multi-file Tabix case](../../packages/core/src/data/sources/lazy/tabixSource.test.js#L404).
      [Worker placement](../../packages/core/src/data/worker/placement.js)
      excludes `regexFold`. Run the child's numeric conversion formula and
      threshold filter together on the main thread and again in a worker. A lone
      worker filter over host data would return indices only. Compare sample
      order, values, domains and tooltip output before and after changing the
      threshold. In encoded mode, read `passesFilter` only through a tooltip
      expression and check that it stays out of public records. Verify that the
      worker returns `passesFilter` and omits the original `FILTER` column.
- [x] In separate runs with the encoded policy, use `datum.record[key]` and
      `datum[key]` in host-side encodings. Change `key` after publication and
      compare each result with local execution. Inspect the terminal worker
      replies. The first must keep `record` and omit an unused column. The
      second must retain the full row. Sharing one output would mask the
      difference.
- [x] Check the dense presence example on Canvas, WebGL and WebGPU against SVG.
      Change a parameter-only channel on the same mark and verify it updates.
      Brush and zoom the
      [legend torus](../../examples/core/interaction/legend-brush-torus.json) to
      verify selection order and reactive size.
- [x] Run focused Vitest suites, Core type checks, lint, dependency and release
      checks.

The full suite passed with 6,366 tests. In the browser, the dense rectangle
rendered red and then blue after a parameter update on Canvas, WebGL and WebGPU.
On WebGPU, moving the torus selection changed which points matched the last draw
pass, and zooming increased point size. The existing brush and public record
browser tests also passed.

Keep upstream pruning in
[#815](https://github.com/genome-spy/genome-spy/issues/815), constant folding in
[#585](https://github.com/genome-spy/genome-spy/issues/585), dictionary policy
in [#894](https://github.com/genome-spy/genome-spy/issues/894) and predicate
syntax in [#517](https://github.com/genome-spy/genome-spy/issues/517). Removing
worker projection should leave the accessor correction intact. Whether to
enforce rectangular input within each file remains a separate decision.
