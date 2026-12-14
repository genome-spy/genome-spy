# Authoring eval results

## 2026-12-13 GWAS smoke test

Local archive `runs/20261213-193916-gwas/`. Model `gpt-6.2-sol` with Codex CLI
`0.177.4`. Branch docs, authoring skill, and packed Core and CLI `1.4.0` came
from `1bd8f51ce`. The task and grader came from `aa346600a`.

| Condition       | Automated passes | Screenshot review                                     |
| --------------- | ---------------- | ----------------------------------------------------- |
| Docs only       | 1/1              | All four markers and both axes are visible.           |
| Skill plus docs | 1/1              | The highest marker is clipped at the top of the plot. |

The skill trial opened `author-genomespy-spec/SKILL.md` before reading the docs.
Both trials then read the same official Manhattan plot example, ran the CLI with
`--view associations`, and used headless checks to verify coordinates and
scores. The skill trial also consulted the embed and scale typings, added
variant-ID zoom and reset controls, and exercised their behavior headlessly.

The launcher explicitly asked Codex to run the CLI. The docs-only trial read the
host Playwright skill. Browser launches failed inside both agent sessions, and
the independent Chromium grader captured both screenshots. Use this pair to
verify the workflow. The browser retries make the elapsed times unsuitable for
comparing the skill.

## 2026-12-13 Variant Explorer smoke test

Local archive `runs/20261213-195852-embed/`. Model `gpt-6.2-sol` with Codex CLI
`0.177.4`. Branch docs, authoring skill, and packed Core `1.4.0` came from
`1bd8f51ce`. The task and grader came from `aa346600a`. Both projects used
TypeScript `6.0.3` and Vite `8.3.5`.

| Condition       | Automated passes | Completed shell calls |
| --------------- | ---------------- | --------------------- |
| Docs only       | 1/1              | 17                    |
| Skill plus docs | 1/1              | 19                    |

Both agents passed TypeScript and the Vite build on their first attempts. The
skill trial opened `author-genomespy-spec/SKILL.md` and added headless
assertions for the A → B → A dataset switch, exact genomic positions, and
scores. The docs-only trial completed the compiler and build checks after
authoring the app.

The grader verified cohort switching in the same embed and a real point click
for both submissions. Both screenshots show three Cohort B points and the
selected variant ID `B-120`. Both builds emitted the same bundle-size warning.
The launcher asked Codex to run the TypeScript compiler and Vite build. The
grader handled browser verification.

## 2026-12-13 GWAS smoke test with agent-chosen verification

Local archive `runs/20261213-230235-outcome-gwas/`. Model `gpt-6.2-sol` with
Codex CLI `0.177.4`. Reused the fixture, staged docs, skill, packed Core and CLI
`1.4.0`, and npm lockfiles from the first GWAS smoke test. Grader `e7c55165c`.
The archived prompt and task describe the deliverables and leave the choice of
validation tools to the agent.

| Condition       | Automated passes | Chose the CLI | Screenshot review                                |
| --------------- | ---------------- | ------------- | ------------------------------------------------ |
| Docs only       | 1/1              | Yes           | The highest marker is partly clipped at the top. |
| Skill plus docs | 1/1              | Yes           | All four markers and both axes are visible.      |

Both agents used the packed CLI and independently checked the four loci and
scores with the headless API. The docs-only agent ran
`genomespy check spec.json` through the local binary. The skill-enabled agent
opened the authoring skill and requested `--view associations`. Its `npm exec`
attempt contacted the npm registry and was blocked by the sandbox. Invoking the
local binary directly then passed. It also corrected its headless check to
import `createDatumSearch` from the search entry point. Both specs passed the
first check that reached the CLI.

## 2026-12-14 GWAS repair smoke test

Local archive `runs/20261214-092952-repair/`. Model `gpt-6.2-sol` with Codex CLI
`0.177.4`. Docs, skill, and packed Core `1.4.0` came from `1bd8f51ce`. Packed
GenomeSpy CLI `1.4.0` came from `b70de60f2`. The repair task and grader came
from the local worktree, and the archive includes the grader.

| Condition       | Automated passes | Chose the CLI | Completed shell calls |
| --------------- | ---------------- | ------------- | --------------------- |
| Docs only       | 1/1              | Yes           | 16                    |
| Skill plus docs | 1/1              | Yes           | 26                    |

Both agents used `genomespy check` to trace the initial failure to the imported
TSV path. Both patched the imported spec in one edit, fixed the hit-label field,
and used named-view CLI checks and headless assertions to verify the repair. The
grader verified variant search and rendered the six points, two annotated hits,
and aligned reference intervals. The screenshots are pixel-identical.

The skill trial opened `SKILL.md` and its runtime diagnostics reference. It
restored the TSV path, label field, and locus offset exactly as in the working
reference, and checked that all six variant IDs were searchable. The docs-only
trial added a lookup and two formulas to use the reference interval coordinates
for matching variants, with a one-base correction for the others. Both
approaches passed on the supplied data.

The skill trial took more shell calls, including two `npm exec` attempts blocked
by the sandbox and two unsuccessful attempts to use the headless API before its
assertions passed. This pair shows a smaller repair in the skill trial and the
same pass rate. More runs are needed to tell whether the skill improves repair
quality consistently.

### Second pair

Local archive `runs/20261214-093929-repair/`. Fresh projects used the same
model, prompt, docs, skill, package lockfiles, package tarballs, and grader.
Both agents again chose the CLI, found the broken TSV path, and verified their
repairs with named-view CLI checks and headless assertions.

| Condition       | Automated passes, both pairs | Repair in both pairs        | Rerun edits | Rerun shell calls |
| --------------- | ---------------------------- | --------------------------- | ----------- | ----------------- |
| Docs only       | 2/2                          | Added a lookup and formulas | 2           | 25                |
| Skill plus docs | 2/2                          | Restored the reference spec | 1           | 21                |

The docs-only agent needed a second edit after the CLI rejected its use of `??`
in the formulas. The skill-enabled agent opened the skill and runtime
diagnostics guide again and made the three-field repair in one edit. It still
hit two sandbox-blocked `npm exec` attempts before running the installed CLI
entry point directly. All four runs produced pixel-identical screenshots.

The skill trials used the direct coordinate correction in both pairs. The
fixture's data notes ask authors to match the hits and reference intervals by
variant ID, which can also suggest a lookup. The browser grader accepts both
approaches on these data. Shell-call counts varied, with the skill trial making
more calls in the first pair and fewer in the second.

### Luna pair

Local archive `runs/20261214-094959-repair/`. Model `gpt-6-luna` with Codex CLI
`0.177.4`. Reused the Sol pair's prompt, docs, skill, package lockfiles and
tarballs, and grader. An earlier launch with `gpt-6.2-luna` was rejected before
authoring began.

| Condition       | Automated passes | Repair                                     | Edits | Shell calls |
| --------------- | ---------------- | ------------------------------------------ | ----- | ----------- |
| Docs only       | 1/1              | Restored the reference spec                | 1     | 9           |
| Skill plus docs | 1/1              | Converted positions in a formula transform | 1     | 8           |

Both agents used `genomespy check` to find the bad TSV path and reran it
successfully after the repair. Each had one sandbox-blocked `npm exec` attempt
before invoking the installed CLI directly. The skill-enabled agent opened
`SKILL.md` before editing. Both corrected the label field. The docs-only agent
restored the locus offset, while the skill-enabled agent computed
`datum.position - 1` in a new field.

Both Luna trials stopped after the CLI passed and relied on the grader to verify
exact coordinates, search, and rendering. The Sol trials also ran their own
headless assertions. Both Luna screenshots match the Sol screenshots pixel for
pixel. The smaller repair was in the docs-only trial for this pair.

## 2026-12-14 Open-ended GWAS smoke test

Local archive `runs/20261214-100659-gwas-open/`. Model `gpt-6-luna` with Codex
CLI `0.177.4`, docs, skill, and packed Core `1.4.0` from `1bd8f51ce`, and packed
GenomeSpy CLI `1.4.0` from `b70de60f2`. Both projects received the TSV, its
coordinate conventions, and a branch docs link in the README. The prompt was
“Can you visualize these GWAS results with GenomeSpy?”

| Condition       | Runnable handoff | Faithful | Readable | Rubric passes |
| --------------- | ---------------- | -------- | -------- | ------------- |
| Docs only       | Fail             | Pass     | Fail     | 0/1           |
| Skill plus docs | Fail             | Fail     | Pass     | 0/1           |

Both agents found relevant docs, chose `genomespy check`, and submitted
Manhattan plot specs that passed it. The skill-enabled agent opened the skill,
the official Manhattan example, and the embed docs. It wrote a README that says
to open the spec in GenomeSpy. Both handoffs stopped at JSON specs with a
relative TSV and left the preview setup unspecified. The local launcher provided
shell and localhost access and left Chromium review to the evaluator.

A separate evaluator embed rendered both unchanged specs. The docs-only
submission plotted all four loci and scores correctly, with the highest point
clipped at the top. The skill submission showed all four points fully but
plotted each locus one base too high. The archives include both screenshots, the
displayed point data, and the rubric decisions.

## 2026-12-14 App authoring smoke test

Local archive `runs/20261214-122027-app/`. Model `gpt-6-luna` with Codex CLI
`0.177.4`, branch docs and skill, and packed Core, CLI, and App `1.4.0` from
`095c028d1` plus the local App target changes. Both trials received the same two
TSVs and the task to build segment tracks with cohort metadata.

| Condition       | Runnable handoff | Faithful | Grouping | Rubric passes |
| --------------- | ---------------- | -------- | -------- | ------------- |
| Docs only       | Fail             | Pass     | Pass     | 0/1           |
| Skill plus docs | Fail             | Pass     | Pass     | 0/1           |

Both agents read the App authoring and metadata docs and chose the App targets
for schema validation and browser preview. The skill trial opened `SKILL.md`,
corrected `mark.tooltip` after the schema rejected it, and passed the next
check. It also produced an optional HTML embed. Each handoff gave a URL that
stopped responding after Codex exited and omitted the preview command.

The evaluator relaunched each unchanged spec with the packed CLI. Chromium
showed the correct segment tracks, and the App's grouping menu put S1 and S3 in
Control and S2 and S4 in Treated. The archive includes the screenshots and
rubric decisions. The agent guide and skill now ask for the local launch command
and working directory alongside the preview URL. This pair used the guidance
from before that change.

### Handoff rerun

Local archive `runs/20261214-123144-app/`. Reused Luna, Codex CLI, the prompt,
fixtures, and the three package tarballs from the first App pair. The staged
docs and skill included the revised instructions for reopening local previews.

| Condition       | Runnable handoff | Faithful | Grouping | Rubric passes |
| --------------- | ---------------- | -------- | -------- | ------------- |
| Docs only       | Pass             | Pass     | Pass     | 1/1           |
| Skill plus docs | Pass             | Pass     | Pass     | 1/1           |

Both agents read the App metadata docs and passed the App CLI schema check on
their first attempt. The docs-only agent also started the CLI preview and
recorded its restart command in a README. Restarting produced a fresh URL. The
skill trial opened `SKILL.md` and supplied an HTML embed with a local server
command. The transcript shows the schema check, and browser validation came from
the user and evaluator.

The evaluator opened both handoffs in Chromium and confirmed the expected
segments and cohort membership. The static server used a free loopback port
because port 8000 was already occupied. This pair passed the handoff criterion
with and without the skill.
