[GenomeSpy Core API](../index.md) / HeadlessOptions

# Interface: HeadlessOptions

Options for loading a Core specification in Node.

## Extends

- `Pick`<[`EmbedOptions`](EmbedOptions.md), `"namedDataProvider"` \| `"getSpecOrigin"` \| `"theme"` \| `"themes"`\>

## Properties

### namedDataProvider?

> `optional` **namedDataProvider?**: (`name`) => `any`[]

A function that allows retrieval of named data. There are two ways to provide named data:
1. A data provider (this)
2. Explicit updates using the `updateNamedData` method (the other).

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

#### Returns

`any`[]

#### Deprecated

Declare the dataset in the owning view and provide initial
rows through the specification or update it through
`EmbedResult.datasets.set()` for a top-level declaration or
`ViewHandle.datasets.set()` for a nested declaration.

#### Inherited from

[`EmbedOptions`](EmbedOptions.md).[`namedDataProvider`](EmbedOptions.md#nameddataprovider)

***

### theme?

> `optional` **theme?**: `GenomeSpyConfig`

Base configuration applied before the themes selected by the spec.

#### Inherited from

[`EmbedOptions`](EmbedOptions.md).[`theme`](EmbedOptions.md#theme)

***

### themes?

> `optional` **themes?**: `Record`<`string`, `GenomeSpyConfig`\>

Additional themes available by name to this instance. Built-in names
are reserved. Only themes selected by the root spec are applied.

#### Inherited from

[`EmbedOptions`](EmbedOptions.md).[`themes`](EmbedOptions.md#themes)

***

### getSpecOrigin?

> `optional` **getSpecOrigin?**: (`fragment`) => `string`

Links reported errors to locations in your specification.

Called with a data definition, encoding branch, parameter, transform,
expression reference, or interaction configuration from your specification.
Return a string identifying that object, such as the JSON Pointer `"/encoding/x"` for
`{ field: "position", type: "quantitative" }`. Located errors include this
string and a relative property path in `SpecLocation`.
`getSpecErrorLocation(error)` reads it from errors delivered to `onError`
or rejected by `embed`. Data-loading reports expose `errorLocation` for
located processing errors and `origin` for the data definition itself.

Return `undefined` if the definition's location is unknown. Equivalent data
definitions may share one source; its reports contain one definition's origin.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `fragment` | `object` |

#### Returns

`string`

#### Inherited from

[`EmbedOptions`](EmbedOptions.md).[`getSpecOrigin`](EmbedOptions.md#getspecorigin)

***

### baseUrl?

> `optional` **baseUrl?**: `string`

Absolute HTTP(S) directory URL for relative resources. Overrides spec.baseUrl.
