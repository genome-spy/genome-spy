[GenomeSpy Core API](../index.md) / HeadlessResult

# Type Alias: HeadlessResult

> **HeadlessResult** = `Pick`<[`EmbedResult`](../interfaces/EmbedResult.md), `"views"` \| `"datasets"` \| `"params"` \| `"dataLoading"` \| `"getScaleResolutionByName"` \| `"finalize"`\> & `object`

The initialized Core instance. View handles support data and parameter
operations. Pixel bounds, layout notifications, and mark input require a
browser embed.

## Type Declaration

### whenPropagated

> **whenPropagated**: () => `Promise`<`void`\>

Waits for queued parameter and dataflow computations to settle.
Track network requests triggered by changes through `dataLoading`.

#### Returns

`Promise`<`void`\>
