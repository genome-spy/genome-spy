import { parquetMetadata, parquetRead, parquetSchema } from "hyparquet";
import { markDenseColumn } from "../columnar/fields.js";

/**
 * Assemble the decoder's top-level chunks in file order. A chunk spanning the
 * whole file can be published as-is, including any typed array storage.
 * @param {ArrayBuffer} file
 * @param {import("../../types/flowBatch.js").FileBatch} [batch]
 * @returns {Promise<import("../columnar/block.js").Block>}
 */
export async function readParquetColumns(file, batch) {
    const metadata = parquetMetadata(file);
    const length = Number(metadata.num_rows);
    const fields = parquetSchema(metadata).children.map(
        ({ element }) => element.name
    );
    if (batch) batch.fieldNames = fields;
    /** @type {Record<string, {values: import("hyparquet").DecodedArray, written: number}>} */
    const chunks = Object.create(null);

    await parquetRead({
        file,
        metadata,
        onChunk({ columnName, columnData, rowStart }) {
            const field = (chunks[columnName] ??= {
                values:
                    columnData.length === length
                        ? columnData
                        : new Array(length),
                written: 0,
            });
            if (field.values !== columnData) {
                for (let i = 0; i < columnData.length; i++) {
                    field.values[rowStart + i] = columnData[i];
                }
            }
            field.written += columnData.length;
        },
    });

    /** @type {Record<string, import("../columnar/block.js").Column>} */
    const columns = Object.create(null);
    if (length) {
        for (const name of fields) {
            const field = chunks[name];
            if (field?.written !== length) {
                throw new Error(`Incomplete Parquet column "${name}".`);
            }
            markDenseColumn(field.values);
            columns[name] = field.values;
        }
    }
    return { length, columns };
}
