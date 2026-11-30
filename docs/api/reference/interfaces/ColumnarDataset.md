[GenomeSpy Core API](../index.md) / ColumnarDataset

# Interface: ColumnarDataset

Experimental, unstable input format for `DatasetApi.setColumns()`.

## Properties

### length

> `readonly` **length**: `number`

Number of rows, from 0 to 4,294,967,295. Every column must have this
length.

***

### columns

> `readonly` **columns**: `Readonly`<`Record`<`string`, readonly `unknown`[] \| `Int8Array` \| `Uint8Array` \| `Uint8ClampedArray` \| `Int16Array` \| `Uint16Array` \| `Int32Array` \| `Uint32Array` \| `Float32Array` \| `Float64Array`\>\>

Field names mapped to ordinary arrays or numeric typed arrays. A hole
in an ordinary array represents an absent field at that row.
