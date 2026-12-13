# GenomeSpy CLI

Use `genomespy check` to validate a Core JSON specification and run its initial
dataflow in Node. Run the command from your project directory. Replace `X.Y.Z`
with the exact installed version reported by `npm ls @genome-spy/core`.

```sh
npm install --save-dev --save-exact @genome-spy/cli@X.Y.Z
npm exec -- genomespy check spec.json
npm exec -- genomespy check spec.json --json --view observations
```

Local specifications, relative imports, and data files must resolve inside the
working directory. Relative URLs start at the spec's directory or its authored
`baseUrl`. The command opens a loopback listener on the first local file
request. Inline data and remote HTTP(S) resources work without that listener.

The JSON report identifies the target package version, check outcomes, and
diagnostics. `schemaScope` is `"entry-document"`. Core loads and checks imported
views during runtime initialization. `--view` includes up to five transformed
rows from a uniquely named unit view. Exit status 0 means the requested checks
passed, 1 means a check failed, and 2 means the arguments or installation
prevented the check. The default deadline is 60 seconds. Set `--timeout-ms` for
slower checks.

Use a browser preview to check visual appearance, interaction, App specs, and
viewport-dependent data. See the
[authoring guide](https://genomespy.app/docs/using-genomespy-with-coding-agents/index.md).
