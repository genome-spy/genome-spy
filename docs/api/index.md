# JavaScript API

GenomeSpy's JavaScript API supports embedding visualizations, controlling live
view hierarchies, updating runtime state, attaching developer inspection tools,
exporting images, and customizing embed behavior.

The `embed` function returns a promise that resolves into an object that
provides the current public API. The API is documented in the [interface
definition](https://github.com/genome-spy/genome-spy/blob/master/packages/core/src/types/embedApi.d.ts).

For practical examples of using the API, explore the
[live embed examples](https://genomespy.app/docs/api/embed-examples/) or browse
their source in the
[embed-examples package](https://github.com/genome-spy/genome-spy/tree/master/packages/embed-examples).

## API topics

- [API reference](./reference/index.md)
- [Embedding and entry points](./embedding.md)
- [View hierarchy](./views.md)
- [Runtime state](./runtime-state.md)
- [Coordinates](./coordinates.md)
- [Datum search](./search.md)
- [Inspector](./inspector.md)
- [Instance, events, and export](./instance.md)
- [Embed options](./embed-options.md)
- [Experimental worker execution](./worker-execution.md)
- [Editor integration](./editor-integration.md)
