# Pull request site previews

## Reconciliation

- Completed the PR build for the current head of PRs targeting `master`.
  [Build PR site preview](../../.github/workflows/pr-preview-build.yml) builds
  docs, Inspector, Playground and embedding examples. It includes shared data
  and generates local schemas. The release site, published schema aliases and
  package previews remain separate. Pushes to `master` do not trigger it.
- Completed the separate
  [deployment workflow](../../.github/workflows/pr-preview-deploy.yml) following
  [Vega's workflow split](https://github.com/vega/vega/blob/b9fb458657e25dce6891c6968a0c62275dd69c59/.github/workflows/editor-preview-deploy.yml).
  It checks the workflow and live PR against GitHub metadata, serializes by PR
  number and rechecks eligibility after waiting. Only the static docs and
  Playground directories reach Cloudflare. The deploy job never checks out PR
  code. The preview environment allows only `master`.
- Completed the single bot comment with preview links, commit and public-data
  warning. Created the `preview` label and documented its effect on future fork
  pushes and existing URLs in [CONTRIBUTING.md](../../CONTRIBUTING.md).
- Verified both workflows with actionlint. Simulated PR events covered internal
  and labeled fork builds, stale heads, repository mismatches, closed and
  retargeted PRs, missing artifacts, removed labels and comment updates. Staging
  excluded root control files and rejected symlinks. The local build contained
  1,200 files and all 296 catalog specs. Playground rendered the shared sine
  plot and loaded its CSV in Chromium. The docs and embedding entry points were
  present.
- Discarded live deployment and comment checks as pre-merge acceptance criteria.
  GitHub loads the deployment workflow from the default branch. The first
  eligible PR after merge can verify publication and a subsequent push can
  verify the stable link. A real fork with and without the label is also
  post-merge verification. These live outcomes have not been tested.

The change affects CI and contributor guidance only. It needs no package release
or migration.
