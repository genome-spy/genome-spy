/**
 * Narrow a reader's ordered field index in place. A missing required name
 * needs the complete input for diagnostics. Matching names can introduce
 * samples even if their values are never displayed.
 * @param {Set<string> | Map<string, number>} fields
 * @param {import("../columnar/operator.js").HeaderProjection} projection
 */
export default function projectHeader(fields, { required, retained, matches }) {
    for (const name of required) if (!fields.has(name)) return;
    for (const name of fields.keys()) {
        if (!retained.has(name) && !matches?.some((p) => p.test(name)))
            fields.delete(name);
    }
}
