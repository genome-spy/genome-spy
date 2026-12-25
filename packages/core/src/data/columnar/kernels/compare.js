import compareValues from "../../../utils/ascending.js";

/**
 * Repeated column values often tie. Keep this shortcut local because checking
 * equality first adds a string comparison for distinct values in expression sorts.
 * @param {any} a
 * @param {any} b
 */
export function ascending(a, b) {
    return a === b ? 0 : compareValues(a, b);
}

/**
 * Keep one- and two-field sorts free of dynamic reader lookups. Read each
 * subsequent field only on a tie, as it may require decoding a string.
 * A scalar direction applies only to the first field.
 * @template T
 * @param {((row:T)=>any)[]} reads
 * @param {import("../../../spec/transform.js").CompareParams["order"]} [order]
 * @returns {((a:T,b:T)=>number) | null}
 */
export function compare(reads, order) {
    if (!reads.length) return null;
    const orders = Array.isArray(order) ? order : [order];
    const primary = orders[0] === "descending" ? -1 : 1;
    const [first, second] = reads;

    if (reads.length === 1)
        return (a, b) => primary * ascending(first(a), first(b));
    if (reads.length === 2) {
        const secondary = orders[1] === "descending" ? -1 : 1;
        return (a, b) =>
            primary * ascending(first(a), first(b)) ||
            secondary * ascending(second(a), second(b));
    }

    return (a, b) => {
        for (let i = 0; i < reads.length; i++) {
            const read = reads[i];
            const c = ascending(read(a), read(b));
            if (c) return orders[i] === "descending" ? -c : c;
        }
        return 0;
    };
}
