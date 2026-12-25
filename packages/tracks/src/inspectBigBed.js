import { checkUrl } from "./shared.js";

/**
 * @typedef {object} BigBedSchema
 * @property {number} definedFieldCount Standard BED columns.
 * @property {number} fieldCount All columns, including custom fields.
 * @property {import("@gmod/bed").AutoSqlSchema["fields"] | null} fields Ordered AutoSQL fields, or null when the file has no AutoSQL.
 */

/**
 * Inspect a selected BigBed file without reading feature records. The BBI
 * reader also loads the chromosome index, so call this outside generators.
 * @param {string} url
 * @param {{signal?: AbortSignal}} [options]
 * @returns {Promise<BigBedSchema>}
 */
export async function inspectBigBed(url, { signal } = {}) {
    checkUrl(url, "BigBed");
    signal?.throwIfAborted();
    const [{ BigBed }, { default: BED }, { RemoteFile }] = await Promise.all([
        import("@gmod/bbi"),
        import("@gmod/bed"),
        import("generic-filehandle2"),
    ]);
    const filehandle = new RemoteFile(url, {
        async fetch(input, init) {
            const response = await fetch(input, {
                ...init,
                credentials: "omit",
            });
            // An ignored initial Range would otherwise buffer the entire file.
            if (response.status === 200) {
                await response.body?.cancel();
                throw new Error(
                    "Server ignored the BigBed range request for " + url
                );
            }
            return response;
        },
    });
    const { fileType, definedFieldCount, fieldCount, autoSql } =
        await new BigBed({ filehandle }).getHeader({ signal });
    if (fileType !== "bigbed")
        throw new Error("Expected a BigBed file at " + url);

    // Passing an empty string to BED would fabricate a BED12 schema.
    const fields = autoSql ? new BED({ autoSql }).autoSql.fields : null;
    if (
        definedFieldCount < 3 ||
        definedFieldCount > 12 ||
        definedFieldCount > fieldCount ||
        (fields && fields.length !== fieldCount)
    )
        throw new Error("Inconsistent BigBed field counts in " + url);
    return { definedFieldCount, fieldCount, fields };
}
