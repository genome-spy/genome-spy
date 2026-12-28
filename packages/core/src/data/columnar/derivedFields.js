/** @typedef {import("./operator.js").Operator} Operator */
/** @typedef {import("./operator.js").Projection} Projection */
/** @typedef {readonly string[] | ReadonlySet<string>} Roots */

/**
 * Retained rows keep their fields, order and cell presence.
 * @param {ReadonlySet<string> | undefined} reads
 * @returns {Pick<Operator, "inputFields" | "inputField" | "sourceProjection">}
 */
export function passThrough(reads) {
    return {
        inputField: (field) => field,
        sourceProjection: "preserve",
        inputFields: (demand) =>
            !reads || demand === "*" ? "*" : demand.union(reads),
    };
}

/**
 * Describe columns written on every row while inheriting all other fields.
 * Only opt into fixed reads when the mapping also holds for future collectors.
 * @param {Roots} outputs
 * @param {Roots | undefined} inputs
 * @param {{fixed?: boolean}} [options]
 */
export default function derivedFields(outputs, inputs, { fixed } = {}) {
    const rule = derivedProjection(outputs, inputs);
    return fixed ? rule : { collectorProjection: rule };
}

/**
 * Map reads without asserting that all other fields survive (e.g. sparse outputs).
 * A read still counts when the transform overwrites that field.
 * @param {Roots} outputs
 * @param {Roots | undefined} inputs
 */
export function derivedProjection(outputs, inputs) {
    const written = new Set(outputs);
    return /** @satisfies {Projection} */ ({
        addedFields: written,
        inputField: (field) => (written.has(field) ? undefined : field),
        inputFields(demand) {
            if (demand === "*" || !inputs) return "*";
            const fields = demand.difference(written);
            for (const name of inputs) fields.add(name);
            return fields;
        },
    });
}
