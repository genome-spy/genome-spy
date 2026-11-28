const MULTI_KEY_SEPARATOR = "|";
const MULTI_KEY_ESCAPE = "\\";

/** @typedef {import("../spec/channel.js").Scalar} Scalar */
/** @typedef {(row: number, field: number) => unknown} KeyPartReader */
/**
 * @template Value
 * @typedef {{length: number, readPart: KeyPartReader, readValue: (row: number) => Value}} KeyBatch
 */

/**
 * Lazily indexes the authored key of each row in a publication. Callers can
 * store records or row positions and bind key readers once per batch.
 * @template Value
 */
export default class KeyIndex {
    /** @type {Map<Scalar, Value> | undefined} */
    #index;

    /** @type {string[]} */
    #keyFields = [];

    invalidate() {
        this.#index = undefined;
    }

    /**
     * @param {string[]} keyFields
     * @param {readonly Scalar[]} keyTuple
     * @param {Iterable<KeyBatch<Value>>} batches
     * @returns {Value | undefined}
     */
    find(keyFields, keyTuple, batches) {
        if (!keyFields || !keyFields.length) return;

        if (keyFields.length !== keyTuple.length) {
            throw new Error(
                `Key tuple length ${keyTuple.length} does not match fields [${keyFields.join(", ")}]`
            );
        }

        if (
            !this.#index ||
            this.#keyFields.length !== keyFields.length ||
            this.#keyFields.some((field, index) => field !== keyFields[index])
        ) {
            this.#index = this.#buildIndex(keyFields, batches);
            this.#keyFields = keyFields.slice();
        }

        return this.#index.get(
            readKey(keyFields, (_row, field) => keyTuple[field], 0)
        );
    }

    /** @param {string[]} keyFields @param {Iterable<KeyBatch<Value>>} batches */
    #buildIndex(keyFields, batches) {
        /** @type {Map<Scalar, Value>} */
        const index = new Map();
        for (const { length, readPart, readValue } of batches) {
            for (let row = 0; row < length; row++) {
                const key = readKey(keyFields, readPart, row);
                if (index.has(key)) {
                    const duplicate =
                        keyFields.length === 1
                            ? key
                            : keyFields.map((_, field) => readPart(row, field));
                    throw new Error(
                        `Duplicate key detected for fields [${keyFields.join(", ")}]: ${JSON.stringify(duplicate)}`
                    );
                }
                index.set(key, readValue(row));
            }
        }
        return index;
    }
}

/** @param {string[]} fields @param {KeyPartReader} readPart @param {number} row */
function readKey(fields, readPart, row) {
    if (fields.length === 1) {
        return validateKeyComponent(readPart(row, 0), fields[0]);
    }
    let key = "";
    for (let field = 0; field < fields.length; field++) {
        if (field > 0) key += MULTI_KEY_SEPARATOR;
        key += encodeKeyPart(
            validateKeyComponent(readPart(row, field), fields[field])
        );
    }
    return key;
}

/**
 * @param {unknown} value
 * @param {string} fieldName
 * @returns {import("../spec/channel.js").Scalar}
 */
function validateKeyComponent(value, fieldName) {
    if (value === undefined) {
        throw new Error(
            `Key field "${fieldName}" is undefined. Ensure all key fields are present in the data.`
        );
    }

    if (value === null) {
        throw new Error(
            `Key field "${fieldName}" is null. Ensure all key fields are present in the data.`
        );
    }

    if (
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
    ) {
        throw new Error(
            `Key field "${fieldName}" must be a scalar value (string, number, or boolean).`
        );
    }

    return value;
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeKeyString(value) {
    const needsEscaping =
        value.indexOf(MULTI_KEY_ESCAPE) !== -1 ||
        value.indexOf(MULTI_KEY_SEPARATOR) !== -1;

    if (!needsEscaping) {
        return value;
    }

    let escaped = "";
    for (let i = 0; i < value.length; i++) {
        const char = value[i];
        if (char === MULTI_KEY_ESCAPE || char === MULTI_KEY_SEPARATOR) {
            escaped += MULTI_KEY_ESCAPE;
        }
        escaped += char;
    }

    return escaped;
}

/**
 * @param {import("../spec/channel.js").Scalar} scalar
 * @returns {string}
 */
function encodeKeyPart(scalar) {
    if (typeof scalar === "string") {
        return escapeKeyString(scalar);
    }

    return String(scalar);
}
