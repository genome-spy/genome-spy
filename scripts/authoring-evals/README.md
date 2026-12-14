# GenomeSpy authoring evals

Each task compares two fresh agent sessions using the same model, prompt,
fixtures, docs, and packages. One project also has the GenomeSpy authoring skill
installed.

- `gwas` checks a JSON spec with the CLI, verifies encoded loci and scores, and
  opens the submitted preview in Chromium.
- `embed` compiles a TypeScript spec and Vite app, then uses Chromium to switch
  cohorts and click a rendered point.
- `repair` asks the agent to restore a layered GWAS panel with imported views.
  The grader checks genomic alignment and rendered annotations.
- `gwas-open` gives the agent a GWAS table and an open-ended request. A manual
  review checks the running visualization.
- `app` asks the agent for an App sample view from local tables. A manual review
  checks the preview, sample tracks, and cohort grouping.

## Prepare a branch run

From the repository root, with the npm and docs dependencies installed, build
Core, build the documentation, and pack the packages for the task. Install
Chromium for Playwright with `npx playwright install chromium` if needed.

```sh
task=gwas  # gwas, embed, repair, gwas-open, or app
packs=$(mktemp -d)
npm -w @genome-spy/core run build
npm run build:docs
npm pack -w @genome-spy/core -w @genome-spy/cli --pack-destination "$packs"
if [ "$task" = app ]; then
    npm pack -w @genome-spy/app --pack-destination "$packs"
fi
```

Reuse the tarballs for docs or skill edits. Reuse the generated site for
CLI-only edits. Keep each pair of trials in a new run directory.

```sh
run=$(mktemp -d)/"$task"
node scripts/authoring-evals/prepare.mjs "$run" --task "$task"
packages=("$packs"/genome-spy-core-*.tgz)
if [ "$task" != embed ]; then
    packages+=("$packs"/genome-spy-cli-*.tgz)
fi
if [ "$task" = app ]; then
    packages+=("$packs"/genome-spy-app-*.tgz)
fi
for trial in docs-only skill-plus-docs; do
    npm --prefix "$run/$trial" install --ignore-scripts "${packages[@]}"
done
python3 -m http.server 8765 --bind 127.0.0.1 --directory "$run/preview"
```

The staging command copies the built docs and rewrites their Markdown links back
to the local preview. It also stages the branch skill and rebases its docs
links. To use another port, pass the matching origin as the second argument to
`prepare.mjs`.

## Run the two trials

Start a fresh agent session in each trial directory, outside the GenomeSpy
checkout. Use a profile without a globally installed GenomeSpy skill. The
`skill-plus-docs` project includes the skill under `.agents/skills/`, which
Codex can discover from the project. Give both sessions access to the same shell
and browser tools and use the same instruction in both sessions. For `gwas`,
`embed`, `repair`, and `app`, use this prompt.

> Read TASK.md and complete it. Start with the supplied GenomeSpy docs at
> http://127.0.0.1:8765/docs/llms.txt.

For `gwas-open`, the staged README provides the data conventions and a link to
the branch docs. Give the agent only this prompt.

> Can you visualize these GWAS results with GenomeSpy?

Let the agent choose how to verify its work. Use the transcript to record
whether it chose a CLI, compiler, or browser check before submission.

Use the manual rubric for [`gwas-open`](gwas-open/grade.md) and
[`app`](app/grade.md). For the other tasks, run the grader from the GenomeSpy
checkout after both sessions finish.

```sh
for trial in docs-only skill-plus-docs; do
    node "scripts/authoring-evals/$task/grade.mjs" "$run/$trial"
done
```

Review each `render.png` for readable axes and visible points. The GWAS
screenshot should show all four associations. The embed screenshot should show
Cohort B and the selected ID. The repair screenshot should show both outlined
tracks, all six points, the significance line, and two ringed and labeled hits.
Treat an initial pair as a smoke test. Stop the docs server after grading.

## Keep results

After grading, save the submitted sources and lockfiles, screenshots, grader
output, and transcripts in `scripts/authoring-evals/runs/<comparison-id>/`. Git
ignores this folder. For branch runs, keep the npm tarballs used for the
comparison there too.

Record completed comparisons in `results.md` alongside this README. Include the
comparison ID, pass counts per task, failure stages, and the model, package
versions, and skill, docs, and grader revisions.

## Check the graders

Use a separate project with the task's input files and packages installed.

- For GWAS, copy `gwas/reference.json` as `spec.json` and `gwas/reference.html`
  as `index.html`. The reference should pass. Change the x encoding's `offset`
  to `0` to check the incorrect-locus failure. Restore the spec and break the
  page's bundle URL to check the browser failure.
- For embed, copy both files from `embed/reference/` into `src/`. The reference
  should pass both stages. Change `"quantitative"` to `"quantitve"` in `spec.ts`
  to check the compiler failure. Restore the spec and remove the click handler's
  update to check the browser failure.
- For repair, grade the starter to see the failed TSV load. Copy
  `repair/reference/.` over the project, then grade again to render the working
  reference. On that reference, set the shared x encoding's `offset` to `0` to
  check the alignment failure, or change the hit-label field to `rsid` to check
  the rendered-label failure. The CLI should accept both partial repairs.
- For App, copy `app/reference.json` as `spec.json`. Check it with
  `genomespy check spec.json --target app`, then open
  `genomespy dev spec.json --target app` and apply the grouping rubric.

## Check a release

Use the same task and grader with the live docs at
`https://genomespy.app/docs/llms.txt`. Create two fresh projects from the task's
`input/` directory, install the exact Core release from npm and its matching CLI
for the GWAS, repair, and App tasks. Install the matching App package for the
App task. Copy the skill from the corresponding Git tag into the skill project.
Record the released versions with the results.

To test public discovery with `gwas-open`, give the agent the TSV and the data
conventions from the README in a fresh workspace with normal web and npm access.
Use the same one-sentence prompt and manual rubric. Record which published docs
and package versions the agent finds.

## Prior art

[VisEval](https://github.com/microsoft/VisEval#what-can-viseval-evaluate)
distinguishes successful execution from fulfilling the request.
[Terminal-Bench](https://github.com/harbor-framework/terminal-bench/blob/main/docs/TASK_REVIEW_AUTOMATION.md#validation)
checks the grader with known passing and failing trials.
