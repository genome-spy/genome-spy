# GenomeSpy CLI for spec authoring

This plan covers the CLI checker and live preview for Core and App in
[#828](https://github.com/genome-spy/genome-spy/issues/828). The public
[spec-authoring skill](../../skills/author-genomespy-spec/SKILL.md) gives agents
a workflow to edit, diagnose, check, and preview local specs.

## First release

```sh
npm install --save-dev @genome-spy/cli
npm exec -- genomespy check spec.json --json
npm exec -- genomespy check spec.json --json --view observations
```

- Publish a Node workspace at `packages/cli` with a `genomespy` npm binary. Use
  Core as a peer dependency. Resolve the schema and runtime from the same Core
  installation selected by the local CLI's package resolution and report its
  version. Use the resolved package location to read the manifest, since Core
  does not export a `package.json` subpath. Check the Core dependency inside the
  command so an unavailable or incompatible version can be reported as a setup
  diagnostic in either output mode.
- Parse the input, validate it with `@genome-spy/core/schema.json`, and then
  initialize through `@genome-spy/core/headless`. Reuse the repository's Ajv
  configuration as the starting point. Apply schema validation to the entry
  file. Imported views go through Core's usual loading and initialization
  checks. Label the scope of each check in the report.
- Wait for initial computations and inspect `dataLoading.getSnapshot()` even
  when `createHeadless()` resolves. Report both rejected initialization and
  recorded request or processing errors. A successful check covers initial Core
  dataflow. Use the browser for visual checks, interaction, and data that only
  loads on demand.
- In JSON mode, write exactly one bounded object to stdout. Include the spec
  target (`core` in the first release), the installed target package name and
  version when available, the outcome of each check stage, and a short list of
  diagnostics with stage and message. Give schema and runtime their own stages
  so callers can tell which passed or were skipped. Include a file and JSON
  Pointer when Core or the validator can identify one. Leave ordinary logs on
  stderr. Use exit status 0 for a pass, 1 for a failed check, and 2 for usage or
  setup errors. Surface truncation and keep an actionable diagnostic when union
  validation produces many findings. The default text output uses the same
  results.
- Make the optional `--view NAME` read a few transformed rows through
  `ViewHandle.data.read({ scope: "all", limit })`. Resolve a unique authored
  name across the public view tree. Report an actionable error if the view is
  missing, ambiguous, or unreadable. Bound the serialized output as well as the
  row count. Label the result as a sample of loaded rows. Add scale domains
  later if a concrete debugging case calls for them.

App schema validation can follow independently of browser rendering. `dev` can
validate what the browser actually renders, including viewport-driven tracks and
App previews. Keep its browser lifecycle and Inspector integration out of the
one-shot command. Revisit `build` after a viewer template exists.

## Architecture and implementation

[Core](../../packages/core/ARCHITECTURE.md) owns grammar, assembly resolution,
imports, data loading, transforms, and view lifetimes. The CLI owns argument
handling, filesystem access for a local project, and the report. It should use
public Core exports and finalize the headless instance after the check. Keep
rendering and grammar code independent of the CLI. Removing the CLI would then
touch its workspace, release wiring, and documentation.

**Local inputs.** Resolve project URLs against a virtual HTTP origin in the
checker worker. Start a short-lived loopback listener on the first fetch for
that origin. This lets inline specs and remote resources run without a listener
and keeps normal URL resolution in Core. The working directory is the file root.
Require the entry path and served files to resolve to regular files inside that
root, including symlink targets. Resolve the entry's relative `baseUrl` against
the spec's directory and treat it as a directory even when the trailing slash is
omitted. Preserve an absolute HTTP(S) `baseUrl`. Let Core resolve child imports
and their data from each child's base URL. Preserve sibling references inside
the file root and close the listener on success or failure. See
[headless options](../../packages/core/src/types/headless.d.ts) and
[Core's import loader](../../packages/core/src/view/viewUtils.js). This reuses
Core's fetch path without rewriting data definitions or maintaining another spec
loader. Test indexed viewport requests as part of `dev`.

**Diagnostics.** Report the schema stage as entry-document validation. Infer
string discriminators from schema literals. Report an unknown tag at its field
with the allowed values when the union is closed. Use authored fields to rank
branches sharing a tag, and resolve nested unions together at each JSON path.
Use the same object-to-origin approach as
[Playground](../../packages/playground/src/index.js) for the entry document. Use
Ajv instance paths and Core's `getSpecErrorLocation()`, loading origin, and view
path where available. Re-export the existing error-location helper from
`./headless` for Node. Its current root and minimal exports load SVG assets.
Report the imported resource or view when Core identifies it, since the entry
object map cannot locate imported fragments. Check stdout against the packed
command, since Core and its dependencies can also log.
[Core entry](../../packages/core/src/index.js) ·
[Error-location helper](../../packages/core/src/utils/specError.js)

**Termination.** Prove that a stalled HTTP load produces a failure and lets the
process exit within a finite deadline. The current headless entry has no
cancellation option during initialization. Decide the smallest CLI-owned timeout
mechanism during the prototype. Confirm that it ends pending work, releases the
listener, and returns a timeout diagnostic as a failed check. Set and document
the default deadline before release. Revisit the headless lifecycle in a
separate Core change if the prototype exposes a gap shared with other consumers.

**Packaging.** Add the CLI to the existing fixed-version and public release
policy. Update the release checks, pack list, and preview workflow. Verify that
the archive includes the `genomespy` bin target and install the paired Core and
CLI preview in a clean project.
[Changesets configuration](../../.changeset/config.json) ·
[Release tooling](../../scripts/release.mjs) ·
[Archive checks](../../scripts/verifyPackedPackages.mjs) ·
[Preview workflow](../../.github/workflows/preview.yml)

The `v1.4.0` Core tag predates `./headless`, even though the workspace manifest
at the plan's base still uses that version. Set the published peer minimum to
the first Core release with the headless API and Node-safe diagnostic export
used by the CLI. If both ship together, verify the peer range and lockfile in a
rehearsal of the version commit. Prove a clean workspace install before and
after the bump, and verify the final paired archives. Confirm the initial npm
publication path and configure the existing trusted-publisher workflow for the
CLI.
[Core manifest at v1.4.0](https://github.com/genome-spy/genome-spy/blob/v1.4.0/packages/core/package.json)
· [GenomeSpy release instructions](../../CONTRIBUTING.md#releases) ·
[npm trusted publishing setup](https://docs.npmjs.com/trusted-publishers/#configuring-trusted-publishing)

[JBrowse's validator](https://jbrowse.org/jb2/docs/cli/#jbrowse-validate) offers
a useful precedent for a one-shot JSON report alongside human-readable output.
Its [authoring skill](https://jbrowse.org/jb2/docs/agents_skills/) uses the
validator in an agent exercise. GenomeSpy can use its existing headless runtime
for the checks that depend on real data and transforms.

## App validation path

Keep schema validation independent of runtime initialization. The first release
runs both with Core. A follow-up can add App schema validation to the same
command, for example
`genomespy check app.json --target app --schema-only --json`. Keep Core as the
default. Select App explicitly because the grammars overlap. Use the schema
exported by the installed target package and treat a spec's `$schema` URL as
editor metadata.

Validate the entire `AppRootSpec` against `@genome-spy/app/schema.json`. The
separate JSON export already ships with App and can be read without loading its
browser runtime. Resolve App only for the App target. Keep the existing
diagnostic shape, report the installed App version, and mark runtime checks as
skipped for schema-only runs. Offer `--view` when the selected check can
initialize a runtime. [App spec types](../../packages/app/src/spec/appSpec.d.ts)
· [App package exports](../../packages/app/package.json)

Use the browser App embed for a later runtime check. Sample identity, metadata,
track readiness, and bookmarks use App's lifecycle and state. A successful
schema check establishes the document's shape. The browser check can establish
whether App loads and shows the intended sample tracks.
[App architecture](../../packages/app/APP_ARCHITECTURE.md)

For the App follow-up, install the packed App package beside the CLI and check
the [sample tracks example](../../examples/app/samples.json). Verify that the
App schema accepts it. Set `samples.identity` to a number and check that the
diagnostic points to `/samples/identity`. Confirm that the report shows the
installed App version and a skipped runtime. Keep the existing Core command
working with just CLI and Core installed.

## Delivery and acceptance

One implementation milestone ships the Core checker and an authoring-skill
workflow. Tentative commit `feat(cli): add headless Core spec checking`. Update
the public skill and coding-agents guide with the install and check commands for
a compatible published CLI, a diagnostic-and-repair example, and the scope of
headless checks. Keep the existing schema, Node headless, and browser recipes
available for projects without the CLI. Document the error-location export in
the headless API guide. Add a feature changeset covering the CLI and its Core
API addition.

- Check a spec in a subdirectory with an authored relative `baseUrl` with no
  trailing slash. Import a view that uses a relative TSV in a sibling directory
  whose name contains a space. Verify that a missing TSV yields a loading
  diagnostic and that paths and symlink targets outside the file root are
  rejected.
- Check invalid JSON and a schema error with an actionable location. Use a
  schema-valid TSV spec with a misspelled encoded field to prove the runtime
  catches a distinct failure. Correct the field and verify that the probe
  returns the expected transformed value.
- Install the CLI and Core archives in an isolated npm project in a
  built-package CI job after schema generation. Use the shipped binary to verify
  the Core target and version, stage outcomes, exit statuses, one JSON object on
  stdout, and truncation on large output. Exercise setup diagnostics when Core
  is missing or incompatible, and a deadline with a local HTTP response that
  stalls. The packed Core checker works with no App package installed. Keep
  artifact-independent tests in the regular Vitest job.
- Check the
  [categorical clustered heatmap](../../examples/docs/grammar/transform/dendrogram/clustered-heatmap-band.json)
  as a composed example with derived order and shared scales. Verify that the
  headless check does not require the browser pipeline for this case.
- Give an agent the updated public skill and local TSV fixture, and have it
  diagnose and repair the typo using the shipped command. Verify the fixed spec
  and the expected value independently. Run the focused CLI suite and the
  applicable static, packing, and release checks.

## Implementation verification

The Core checker is implemented in the CLI workspace. The focused run passed 27
CLI, Core headless, and release-tool tests. The seven packed-command cases
passed on the development manifests and again after Changesets versioned a
disposable snapshot to Core and CLI 1.5.0. That rehearsal included clean
installs on both sides of the version bump, a rebuilt Core archive, and a fresh
consumer install.

The authoring-skill exercise identified a TSV encoding typo at
`/encoding/x/field`. After the correction, the packed command returned
transformed values of 38 and 30, which matched the input independently. Lint,
Core and CLI TypeScript checks, Changesets checks, and the documentation build
passed. The generated Markdown includes the CLI workflow.

The review fixes passed ten packed checks, including an inline heatmap with
socket listening disabled, a formula typo with unrelated branches filtered out,
and an invalid import attributed to runtime initialization. The same formatter
surfaced the formula typo against the App schema.

The centralized selector passed thirteen packed checks and three focused CLI
unit tests. The regressions cover known and unknown lazy tags, nested marks,
shared transform tags, and App-style backend tags including an open alternative.
The generated App schema also produced focused pointers for its metadata backend
and nested transform errors.

The later preview and App milestones below delivered App schema checks and
browser-backed inspection. HTML generation remains a follow-up in #828.
Initial registry publication and hosted preview are release operations.

Keep this plan for draft review, reconcile remaining work before retiring it,
and follow the repository's plan-retirement workflow before merge.

## Core live preview

Add `genomespy dev spec.json [--port N]` as the next delivery for #828. Start a
loopback listener on an available port by default and print a preview URL. Allow
a fixed port for repeatable handoffs. The browser uses the installed Core bundle
and its normal embed lifecycle. Saving the entry spec or a local resource used
by the preview reloads the page. A Core diagnostic or a broken entry file should
remain visible while the user edits and retries.

The CLI owns the listener, viewer page, and watched local files. Reuse the
checker’s canonical file checks and entry-base resolution. Serve project files
under a dedicated URL prefix rooted at the working directory. Serve the
installed browser bundle and its chunks under a separate prefix. Use Core’s
usual import and data loaders, and support single byte ranges for indexed
resources. Keep the existing check command and its JSON contract. The first
preview covers standalone Core specs. App support, Inspector queries, and
generated websites are follow-ups. Removing the preview should affect its
command, viewer, tests, and docs. Shared file helpers still belong to the
checker.

One milestone delivers the command and updates the CLI README, agent guide,
authoring skill, and existing release fragment. Verify the packed command with
nested imports, an authored relative base URL, a local range request, and reload
after an edit. Open the packed preview in Chromium and inspect a real plot and
recovery after an invalid edit. Run focused CLI checks and rebuild the agent
docs. The tentative commit is `feat(cli): preview Core specs in the browser`.

The packed CLI suite passed all 15 cases. The new case covers the HTML and
browser module, a nested spec with a relative base URL, byte ranges, an
out-of-project symlink, and reload after changes to the entry and a loaded data
file. Chromium rendered the layered GWAS plot from a fresh tarball install and
reloaded after invalid JSON and a missing import. Core displayed its native
import diagnostic and the plot returned after the entry was restored.
TypeScript, lint, release policy, and the HTML and Markdown docs build passed.

### Scope files to the preview

Use the working directory as the outer path boundary so a nested entry can load
sibling imports and their data without moving either. Build the public file set
from the entry and local URL imports, static data declarations, and their known
default index sidecars. Keep the spec grammar traversal on the CLI side and
restrict it to view and data declarations. Inline rows and URL lists loaded at
runtime do not grant file access. A repeatable `--allow PATH` grants an
additional file or directory within the working directory for runtime URLs and
external indexes. The graph is rebuilt on observed edits to replace stale
grants.

Check logical and canonical paths for protected files, and check canonical
targets again when opening resources. Keep the browser bundle in its own
directory. Block cross-origin resource embedding and suppress referrers from the
per-run preview URL. Translate file read failures to project-relative browser
diagnostics and keep raw exceptions in the terminal.

Extend the packed test with a sibling import, its data and byte ranges, an
unrelated file, an explicit grant, and protection for hidden files. Verify a
changed import removes an old grant and that a missing entry recovers without
revealing its absolute path. Document the grants beside the preview command.
This stays in the existing preview milestone and release fragment.

The scoped preview passed all 15 packed CLI cases, including grant revocation
after an import edit and a project-relative error for the missing entry. A fresh
packed install rendered a Chromium preview from `foo/spec.json` with sibling
imports and shared TSVs. An unrelated file in that same project returned 404.
TypeScript, lint, formatting, release policy, and the regenerated agent docs
passed. The independent re-review found no remaining blocker.

## App authoring parity

Select App explicitly with `--target app` for `check` and `dev`. Core remains
the default. Check App with its installed schema and the same JSON diagnostics,
leaving runtime stages skipped. Allow explicit `--schema-only` for either
target. App runtime verification uses the browser preview and its normal
sample-readiness lifecycle.

The CLI owns target selection and package resolution. Preview App using its
published browser export and stylesheet, preserving the existing renderer
lifecycle and debugger handle. Extend project grants for literal App identity,
metadata, and bookmark references. Use explicit grants for dynamic resources and
data behind metadata-source imports. Resolve App only on the App path. Keep the
App package's v2.0 packaging migration in
[#827](https://github.com/genome-spy/genome-spy/issues/827).

Deliver the commands, agent guidance, and one small App authoring eval. Use
local sample segments and a metadata table. Grade the preview, correct sample
tracks, and a cohort grouping interaction. Verify a clean packed installation
with and without App, an App-specific invalid field, App browser assets, and
rendering and grouping with the known-good fixture. The tentative commit is
`feat(cli): check and preview GenomeSpy App specs`.

The App milestone passed all 16 packed CLI cases, TypeScript, release policy,
and the agent docs build. Chromium rendered the reference and both Luna
submissions and verified cohort grouping. Both rerun handoffs reopened
successfully after the agent guide and skill added restart instructions.
[App eval results](../../scripts/authoring-evals/results.md)
