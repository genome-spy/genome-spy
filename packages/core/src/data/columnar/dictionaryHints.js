/** @typedef {import("./graph.js").Handle} Handle */

/**
 * Start with scale uses on reader relations. The graph folds these into
 * producer preferences in reverse order, independently of column pruning.
 * @extends {Map<Handle, Map<string, number>>}
 */
export default class DictionaryHints extends Map {
    /**
     * Positive weights prioritize candidates within a publication's budget.
     * Zero prefers plain values even if a sibling requested encoding.
     * @param {Handle} handle
     * @param {string} field
     * @param {number} uses
     */
    add(handle, field, uses) {
        let fields = this.get(handle);
        if (!fields) this.set(handle, (fields = new Map()));
        const previous = fields.get(field);
        fields.set(
            field,
            uses === 0 || previous === 0 ? 0 : (previous ?? 0) + uses
        );
    }

    /** @param {Handle} handle @param {import("./graph.js").Transform} node */
    propagate(handle, { primary, operator }) {
        const fields = this.get(handle);
        if (fields) {
            const inputField =
                operator.collectorProjection?.inputField ?? operator.inputField;
            for (const [field, uses] of fields) {
                if (operator.dictionaryOutputs?.includes(field)) continue;
                fields.delete(field);

                const input = inputField
                    ? inputField(field)
                    : operator.fieldOrigin?.(field) === "input"
                      ? field
                      : undefined;
                if (input !== undefined) this.add(primary, input, uses);
            }
            if (!fields.size) this.delete(handle);
        }

        // These are reads of the input, even if the operator replaces the field.
        if (operator.dictionaryKey !== undefined)
            this.add(primary, operator.dictionaryKey, 1);
        for (const field of operator.indexedExpressionFields ?? [])
            this.add(primary, field, 0);
    }
}
