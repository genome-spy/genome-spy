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
