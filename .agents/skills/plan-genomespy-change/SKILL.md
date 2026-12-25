---
name: plan-genomespy-change
description:
  Plan GenomeSpy changes, review architectural fit and maintain project
  journals. Use for substantial features, design or migration proposals, changes
  to subsystem boundaries and work on plans, experiments or findings under
  plans/. Skip for brief conversational plans for routine edits.
---

# Plan a GenomeSpy change

Always create or update a written plan before implementing a substantial new
feature, even when the user has not explicitly asked for a plan.

For implementation work, use the
[delivery workflow](../prepare-genomespy-change/SKILL.md#choose-the-delivery-workflow).

## Check architectural fit

For localized fixes that preserve public APIs, ownership, and architecture,
inspect ownership and affected callers. Existing discussion can satisfy this
check; no written architecture record is required.

For changes to contracts, ownership, or subsystem boundaries, record a brief
architecture check in existing notes or the required plan:

- Read `ARCHITECTURE.md`, applicable package instructions and current linked
  issues/reviews. Understand the package responsibility map, then trace affected
  paths in depth; distinguish agreed requirements from a PoC or open proposal.
- Identify the native contract and owning subsystem. Trace relevant grammar,
  normalization, state, scopes/scales, renderers, interaction, API and persistence.
  Keep value identity, dependency/resource ownership and disposal consistent.
- Prefer extending existing semantics over parallel vocabulary, state, expressions
  or rendering paths. Reusing helpers alone does not prove architectural fit.
  Generalize across supported uses without inventing speculative frameworks.
- Record the owner, reuse decision, affected consumers and compatibility impact
  with source references. For behavior changes, name a composed or neighboring case
  beyond the demo and how it verifies required backends, inputs and semantics.
- Choose the smallest coherent PR. Split reusable foundations from UI consumers
  when independently useful; do not shrink a diff by moving engine logic into
  specs or omitting required consumers.

## Write the plan

1. Study the current implementation and start at `ARCHITECTURE.md`. Follow only
   the subsystem references relevant to the proposed change.
2. When designing a feature or architecture, study comparable established
   projects. Prefer proven patterns when they fit GenomeSpy and document the
   tradeoffs when a custom design is better.
3. Verify license compatibility before copying or closely adapting code.
   Preserve provenance in the proposal and nearby code comments with wording
   such as `Adapted from ...` or `Based on the design of ...`, a durable source
   link, and any required copyright or license notice.
4. Put the plan at `plans/<feature-name>/<feature-name>-plan.md`. Split a large
   proposal into focused files in the same directory.
5. Ground the proposal in current files, types, and architectural constraints.
6. State goals, non-goals, key decisions, alternatives considered, risks,
   unresolved questions, and acceptance criteria.
7. Divide implementation into coherent milestones that produce meaningful,
   verifiable outcomes. Do not create separate steps solely for measurements,
   plan updates, minor tests, or review fixes unless they materially change
   scope or risk. For each milestone, include:

   - Intended outcome
   - Affected areas and downstream consumers
   - Verification, including cross-subsystem or cross-backend compatibility
     where shared contracts are involved
   - Documentation or migration work
   - A tentative Conventional Commit message

8. Add final integration verification for changes that cross milestone
   boundaries or span multiple subsystems or renderers. Name representative
   real examples and interactions that isolated unit tests cannot cover.

Keep design documents about the current or intended design. Mention discarded
approaches only when their rationale helps explain the selected design.

## Keep a project journal

For large or exploratory projects, start `journal.md` beside the plan as
implementation begins or when the work grows into a comparison of approaches.
Routine changes and read-only reviews need no journal.

Add short chronological entries as decisions are made, including failed
experiments and changes of direction. Record the question, what was tried, what
happened and why the result changed or confirmed the decision. Link relevant
code, commits or issues. Correct earlier conclusions explicitly so readers can
tell which advice still holds. Skip routine progress and raw logs. Include
updates with the relevant milestone.

- For benchmarks, identify the baseline and candidate revisions or describe
  temporary prototypes. Record the workload, environment, command or steps,
  metric, units, repetitions and variability. Check that results agree before
  comparing speed. Keep regressions, inconclusive outcomes and limitations
  alongside gains. Keep private data and sensitive details out of Git.
- Record material findings outside the task as soon as they surface. Identify
  the affected code, evidence, practical cost, any workaround and its limits,
  why the underlying issue is deferred and a possible improvement. Distinguish
  observations from hypotheses. Recording a finding does not expand scope.

## Review the plan

- When the user explicitly requests a plan, do not review it automatically,
  even for a substantial feature. Review it only when the user asks; otherwise,
  gently offer a subagent review when delivering the plan.
- Otherwise, have an independent subagent review plans for substantial new
  features before implementation and address worthwhile findings.

## Implementation review and commits

Apply this strategy when implementation and commits are authorized.

- Define review gates around risk boundaries: shared contracts, architecture,
  public APIs, persistent state, complex performance-critical paths, and final
  integration. Combine adjacent low-risk milestones; avoid separate reviews
  for measurements, wording, documentation-only updates, or trivial fixes.
- When independent implementation reviews are requested, use them for
  substantial milestones and final integration, not every step.
- Ask reviewers to inspect downstream consumers and interactions, not only the
  local diff. Shared mark or encoding changes, for example, must consider every
  applicable renderer, picking path, and export path.
- By default, implement and verify a coherent milestone, review it, apply
  worthwhile correctness and KISS fixes, verify again, and create one clean
  commit. Use separate review-fix commits only when explicitly requested or
  when the fix is independently meaningful.
- Re-review fixes only when they materially change behavior, architecture, or
  risk.

## Review for deletability

When a change adds or widens a feature boundary, ask what it would take to
remove the feature. Identify the shared code, unrelated callers, and public
contracts that removal would touch. Flag concrete dependencies that make removal
harder. A small amount of local duplication can be worth keeping when it lets
implementations change or be removed independently.

## Reconcile the project records

Before retirement, reconcile the plan with the implementation. Complete
outstanding tasks or explicitly mark them as discarded and explain why.
Distinguish final results from intermediate experiments.

Revisit each material out-of-scope finding, especially workarounds still in the
code. Record the outcome and a reason or link in the journal or plan. Mark it
resolved, tracked by an issue, proposed for follow-up, dismissed or accepted as
a limitation. Check for existing issues before proposing new ones. Recommend
worthwhile follow-ups and offer draft issue text. Create issues only with user
authorization.

When readers would need to reconstruct the outcome from a long journal, write a
separate `summary.md` beside it. Explain the final design, decisive evidence,
rejected alternatives, remaining limitations and follow-ups. Link to entries for
details. A short journal needs no separate summary.

## Retire the plan

Apply these rules to the temporary plans, journals, summaries and reports for
this change. Leave unrelated files alone.

- Keep records current in draft PRs. Open questions are expected.
- For branch work, commit the reconciled records together. Preserve that
  revision for
  [PR links](../prepare-genomespy-change/SKILL.md#preserve-project-records-for-review)
  before deleting the records in a later commit. Keep them out of the merge
  diff.
- For direct commits to `master` or `main`, reconcile and remove temporary
  records before staging. Exclude them from every commit and report material
  findings and outstanding follow-ups to the user.
