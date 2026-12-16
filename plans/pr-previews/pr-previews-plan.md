# Pull request site previews

Reviewers should be able to open the PR's Playground, examples and documentation
at a stable public URL. Use Cloudflare Pages Direct Upload with GitHub Actions,
including for internal PRs. This keeps one deployment path and the existing
[release site workflow](../../.github/workflows/docs-and-playground.yml),
versioned schemas and package previews independent. No pushes to master trigger
this workflow. No Core or App interfaces change.

## One milestone

- Build the site on pull_request for open PRs targeting master. Include forks
  only while a maintainer has applied the preview label. Reuse the production
  build commands, directory layout and data assets without publishing schemas.
- Following
  [Vega's workflow split](https://github.com/vega/vega/blob/b9fb458657e25dce6891c6968a0c62275dd69c59/.github/workflows/editor-preview-deploy.yml),
  run deployment on workflow_run from master in the preview environment. Use the
  GitHub run and live open PR metadata to check the source repository, branch,
  head SHA, base and fork label independently. Serialize deployments by source.
  Never execute a PR's code with deployment credentials. Publish only static
  docs and playground subdirectories. Keep Cloudflare control files and build
  inputs out of the deployment root.
- Update a single bot comment with both links, the commit and a warning that
  previews run contributor code. Document label behavior and setup in
  CONTRIBUTING.md. Closing or unlabeling stops updates. Old deployments follow
  Cloudflare retention. The label authorizes future pushes, so reviewers should
  use public data only.
- Check YAML, policy decisions for same-repository, stale and fork runs, and the
  built site including a shared example and embedding examples. After merging,
  check a real PR, a new push, and a fork with and without the label. Live
  verification depends on GitHub and the configured Cloudflare project.

Tentative commit: `ci: publish docs and Playground previews for pull requests`.

## Verification

The local build passed, including all 296 catalog spec paths. Playground
rendered the shared sine plot from the assembled site and loaded its CSV. The
deployment scripts rejected stale, closed, retargeted and unlabeled fork PRs in
simulation. The staging check excluded root control files and rejected symlinks.
Live publication and comment updates remain to be verified after merge.
