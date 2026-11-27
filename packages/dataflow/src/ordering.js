/** @typedef {import("./block.js").Facet} Facet */
/** @typedef {import("./block.js").Table} Table */
/** @typedef {readonly string[]} FieldPath */
/** @typedef {{path: FieldPath, descending: boolean}} NumericOrder */
/** @typedef {{numericOrder?: NumericOrder, contiguousBy?: readonly FieldPath[]}} Ordering */

// A new facet starts without guarantees until its producer certifies them.
/** @type {WeakMap<Facet, Ordering>} */
const orderings = new WeakMap();

/**
 * Certify order across all logical blocks before publishing the facet.
 * Numeric order requires finite values. Contiguity uses SameValueZero for
 * each field in the complete tuple, with Dates grouped by timestamp.
 * @param {Facet} facet
 * @param {Ordering} ordering
 * @returns {Facet}
 */
export function withOrdering(facet, ordering) {
    orderings.set(facet, ordering);
    return facet;
}

/** @param {FieldPath} first @param {FieldPath} second */
function samePath(first, second) {
    return (
        first.length === second.length &&
        first.every((segment, i) => segment === second[i])
    );
}

/** @param {Facet} facet @param {NumericOrder} expected */
export function hasNumericOrder(facet, expected) {
    const actual = orderings.get(facet)?.numericOrder;
    return (
        actual &&
        actual.descending === expected.descending &&
        samePath(actual.path, expected.path)
    );
}

/** @param {Facet} facet @param {readonly FieldPath[]} keys */
export function hasContiguousGroups(facet, keys) {
    const actual = orderings.get(facet)?.contiguousBy;
    return (
        actual?.length === keys.length &&
        actual.every((path, i) => samePath(path, keys[i]))
    );
}

/**
 * Transfer guarantees after retaining a subsequence or writing one top-level
 * field without changing logical row order.
 * @param {Table} input
 * @param {Table} output
 * @param {string} [writtenField]
 */
export function preserveOrdering(input, output, writtenField) {
    for (let i = 0; i < input.length; i++) {
        const ordering = orderings.get(input[i]);
        if (!ordering) continue;
        const numericOrder =
            ordering.numericOrder?.path[0] === writtenField
                ? undefined
                : ordering.numericOrder;
        const contiguousBy = ordering.contiguousBy?.some(
            ([name]) => name === writtenField
        )
            ? undefined
            : ordering.contiguousBy;
        if (
            numericOrder === ordering.numericOrder &&
            contiguousBy === ordering.contiguousBy
        )
            withOrdering(output[i], ordering);
        else if (numericOrder || contiguousBy)
            withOrdering(output[i], { numericOrder, contiguousBy });
    }
    return output;
}
