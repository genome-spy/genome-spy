/**
 * A transform replaces its output roots and always reads its inputs, even
 * when they share a name. Unknown expression inputs require the whole row.
 * @param {readonly string[] | ReadonlySet<string>} outputs
 * @param {readonly string[] | ReadonlySet<string> | undefined} inputs
 * @returns {import("./operator.js").Projection}
 */
export default function derivedFields(outputs, inputs) {
    const written = new Set(outputs);
    return {
        addedFields: written,
        inputField: (field) => (written.has(field) ? undefined : field),
        inputFields(demand) {
            if (demand === "*" || !inputs) return "*";
            const fields = demand.difference(written);
            for (const name of inputs) fields.add(name);
            return fields;
        },
    };
}
