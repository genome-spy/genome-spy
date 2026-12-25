/**
 * Assigns unique values an index number in the order they are encountered.
 *
 * Used to keep categorical GPU encodings stable: once a value gets an index,
 * it must never change for the lifetime of the owning scale.
 *
 * @template T
 */
export default function createIndexer() {
    /** @type {T | undefined} */
    let previousValue;
    let index = 0;

    /** @type {Map<T, number>} */
    const values = new Map();

    /** @param {T} value */
    const indexer = (value) => {
        if (value === previousValue && values.size > 0) {
            return index;
        }

        index = values.get(value);
        if (index === undefined) {
            index = values.size;
            values.set(value, index);
        }
        previousValue = value;
        return index;
    };

    /** @param {Iterable<T>} iterable */
    indexer.addAll = (iterable) => {
        for (const value of iterable) {
            indexer(value);
        }
    };

    /** @param {number} value */
    indexer.invert = (value) => {
        for (const entry of values.entries()) {
            if (entry[1] == value) {
                return entry[0];
            }
        }
    };

    indexer.domain = () => [...values.keys()];

    return indexer;
}
