# Runtime diagnostics

Use these checks with the documented API for your installed GenomeSpy version.

## Inspect a live dev preview

After the plot renders, run the browser checks below in the dev preview's
console or with a browser tool that can evaluate JavaScript in the tab.

```js
const api = window.__genomeSpy.api;
```

This is the active `EmbedResult`. Read it again after each reload. Use
`api.debug.getViewRoot()` and `await api.debug.getModules()` to inspect the same
runtime state as the Inspector, including the view tree, scales, parameters, and
dataflow.
[Inspector snapshot example](https://genomespy.app/docs/api/inspector/index.md#debug-scope)

## The specification fails to open

For a Core project with the matching CLI installed, start from the project
directory.

```sh
npm exec -- genomespy check spec.json --json
```

The report identifies schema, initialization, and data-loading failures. Use the
diagnostic's message and any file or JSON Pointer it supplies to locate the
problem, then rerun the check after editing. For an App spec, add `--target app`
for an entry schema check and use `genomespy dev spec.json --target app` for
runtime verification. For a project without the CLI, start with
[standalone schema validation](https://genomespy.app/docs/grammar/index.md#schema-only-validation).

When debugging in the browser, await `embed()` and keep the returned
`EmbedResult`. In these examples, `embed`, `container`, and `spec` come from the
host application.

```js
const api = await embed(container, spec).catch((error) => {
  console.error("GenomeSpy failed to embed", error);
  throw error;
});
```

A rejection means initialization failed. For errors reported after startup, see
the
[`onError` callback](https://genomespy.app/docs/api/embedding/index.md#api-object).
If the host maps errors to specification text, see
[locating specification errors](https://genomespy.app/docs/api/editor-integration/index.md#locating-specification-errors).

## The spec validates, but the plot is empty or incomplete

Even when `embed()` resolves, individual data sources can fail. Check the
snapshot on the retained `api` for failures.

```js
console.table(
  api.dataLoading.getSnapshot().filter((entry) => entry.status === "error")
);
```

Use the `message` and `viewPath` to identify the failed source or field. When
the host supplies a specification origin mapping, `errorLocation` can identify
the failing declaration and `origin` identifies the source's data definition.
For a failed URL, check the browser's Network panel for the actual request, HTTP
status, or cross-origin error. A processing error calls for checking parsed
column names, data types, and fields after transforms. See the
[data-loading API](https://genomespy.app/docs/api/instance/index.md#data-loading).

If the affected view uses lazy data, wait for the current visible requests
before checking its output. Use a time bound appropriate to the source.

```js
try {
  await api.awaitVisibleLazyData(AbortSignal.timeout(10_000));
} catch (error) {
  console.error("Visible lazy data did not finish", error);
} finally {
  console.table(api.dataLoading.getSnapshot());
}
```

Inspect entries with `status: "error"` and, on timeout, entries still marked
`"loading"`. This wait only covers the current visible requests. Show the
relevant track and navigate to the region you need before waiting. See
[waiting for visible lazy data](https://genomespy.app/docs/api/instance/index.md#waiting-for-visible-lazy-data).

## Data loaded, but marks are missing or values are unexpected

For a named top-level unit view, read a small sample of transformed rows. Set
`view` to the unit's authored `name`. For nested views, resolve the unit using
its [view selector](https://genomespy.app/docs/api/views/index.md).

```js
const unit = api.views.get({ scope: [], view: "observations" });
const { rows, truncated } = unit.data.read({ scope: "all", limit: 5 });
console.log(rows, { truncated });
```

This checks whether the mark's unit has loaded rows after filtering and
transforms. An empty result can explain missing marks. If the rows look right,
check the scale domains and mark settings, then inspect the rendered plot. Use
`scope: "viewport"` to check which records fall within the current positional
domains. For supported scopes and bounded summaries, see
[reading transformed records](https://genomespy.app/docs/api/views/index.md#reading-transformed-records).
