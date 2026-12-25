/** @typedef {import("./graph.js").Handle} Handle */

/**
 * Start with scale uses on reader relations. The graph folds these into
 * source nominations in reverse order, independently of column pruning.
 * @extends {Map<Handle, Map<string, boolean>>}
 */
export default class DictionaryHints extends Map {
    /**
     * A reader that needs plain values on replay wins over a nomination.
     * @param {Handle} handle
     * @param {string} field
     * @param {boolean} [encode]
     */
    add(handle, field, encode = true) {
        let fields = this.get(handle);
        if (!fields) this.set(handle, (fields = new Map()));
        if (fields.get(field) !== false) fields.set(field, encode);
    }

    /** @param {Handle} handle @param {import("./graph.js").Transform} node */
    propagate(handle, { primary, operator }) {
        const fields = this.get(handle);
        if (fields) {
            this.delete(handle);
            const inputField =
                operator.collectorProjection?.inputField ?? operator.inputField;
            for (const [field, encode] of fields) {
                const input = inputField
                    ? inputField(field)
                    : operator.fieldOrigin?.(field) === "input"
                      ? field
                      : undefined;
                if (input !== undefined) this.add(primary, input, encode);
            }
        }

        if (operator.dictionaryKey !== undefined)
            this.add(primary, operator.dictionaryKey);
        for (const field of operator.plainFields ?? [])
            this.add(primary, field, false);
    }
}
