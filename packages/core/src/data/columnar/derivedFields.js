/**
 * Retained rows keep their fields, order and cell presence.
 * @param {ReadonlySet<string> | undefined} reads
 * @returns {Pick<import("./operator.js").Operator, "inputFields" | "fieldOrigin" | "sourceProjection">}
 */
export function passThrough(reads) {
    return {
        fieldOrigin: () => "input",
        sourceProjection: "preserve",
        inputFields: (demand) =>
            !reads || demand === "*" ? "*" : demand.union(reads),
    };
}

/** @typedef {readonly string[] | ReadonlySet<string>} Roots */

/**
 * Describe columns written on every row while inheriting all other fields.
 * Only opt into fixed reads when the mapping also holds for future collectors.
 * @param {Roots} outputs
 * @param {Roots | undefined} inputs
 * @param {{fixed?: boolean}} [options]
 * @returns {Pick<import("./operator.js").Operator, "fieldOrigin" | "collectorProjection"> & import("./operator.js").Projection}
 */
export default function derivedFields(outputs, inputs, { fixed = false } = {}) {
    const projection = derivedProjection(outputs, inputs);
    return {
        fieldOrigin: (field) =>
            projection.addedFields.has(field) ? "output" : "input",
        ...(fixed ? projection : { collectorProjection: projection }),
    };
}

/**
 * A transform replaces its output roots and always reads its inputs, even
 * when they share a name. Unknown expression inputs require the whole row.
 * @param {Roots} outputs
 * @param {Roots | undefined} inputs
 */
export function derivedProjection(outputs, inputs) {
    const written = new Set(outputs);
    return {
        addedFields: written,
        /** @param {string} field */
        inputField: (field) => (written.has(field) ? undefined : field),
        /** @param {import("./operator.js").FieldDemand} demand @returns {import("./operator.js").FieldDemand} */
        inputFields(demand) {
            if (demand === "*" || !inputs) return "*";
            const fields = demand.difference(written);
            for (const name of inputs) fields.add(name);
            return fields;
        },
    };
}
