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

The docs-only trial read the host Playwright skill. Browser launches failed
inside both agent sessions, and the independent Chromium grader captured both
screenshots. Use this pair to verify the workflow. The browser retries make the
elapsed times unsuitable for comparing the skill.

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
This local smoke task assigned browser verification to the grader.
