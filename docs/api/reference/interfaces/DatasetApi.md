[GenomeSpy Core API](../index.md) / DatasetApi

# Interface: DatasetApi

Runtime updates for datasets declared by one exact owner.

The dataset must be declared in the owner's `datasets` property.

## Properties

### set

> **set**: <`T`\>(`name`, `data`) => `void`

Replaces a named dataset declared by the associated owner.

Descendant views that resolve the declaration receive the updated data.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `T` | `unknown` |

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |
| `data` | `T`[] |

#### Returns

`void`

***

### setColumns

> **setColumns**: (`name`, `data`) => `void`

**`Experimental`**

Replaces a named dataset declared by the associated owner using columns.
GenomeSpy snapshots the field mapping and borrows the arrays and their
values. Treat them and any aliases as immutable after publication,
including the backing buffers.

This method and its input format are unstable and may change.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |
| `data` | [`ColumnarDataset`](ColumnarDataset.md) |

#### Returns

`void`

#### Throws

A `TypeError` if the column input is invalid. The current
dataset and any pending load are unaffected.

***

### load

> **load**: (`name`, `data`, `format`) => `Promise`<`void`\>

Decodes an in-memory binary payload and replaces a named dataset declared
by the associated owner.

The built-in Arrow reader supports IPC files and streams. It copies the
addressed bytes and preserves string dictionaries across record batches.
Callers can reuse the input buffer after `load()` resolves. View data
readback returns logical values, including labels and nulls.

A later `load()`, `set()`, valid `setColumns()`, or `reset()` supersedes
a pending load. If the current load fails to decode, the previous data
stays available. A successful replacement resolves after dataflow
propagation and render scheduling, before the next animation frame.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |
| `data` | `ArrayBuffer` \| `ArrayBufferView`<`ArrayBufferLike`\> |
| `format` | [`BinaryDatasetFormat`](BinaryDatasetFormat.md) |

#### Returns

`Promise`<`void`\>

***

### reset

> **reset**: (`name`) => `void`

Restores a named dataset declared by the associated owner to its configured
values.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

#### Returns

`void`
