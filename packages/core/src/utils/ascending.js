/** @param {any} a @param {any} b */
export default function ascending(a, b) {
    if (a === b) return 0;
    if (a == null) return b == null ? 0 : -1;
    if (b == null) return 1;
    if (a < b) return -1;
    if (a > b) return 1;
    // NaN and invalid dates tie with each other and precede other non-null values.
    if (a instanceof Date) a = +a;
    if (b instanceof Date) b = +b;
    return Number(b !== b) - Number(a !== a);
}
