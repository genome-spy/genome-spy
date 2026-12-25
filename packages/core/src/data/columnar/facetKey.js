/**
 * Length-prefix strings to keep delimiters unambiguous. JSON would collapse
 * undefined and non-finite numbers into null and dates into ISO strings.
 * @param {unknown} value
 */
export function encodeKeyPart(value) {
    if (typeof value === "string") return `:${value.length}:${value}`;
    if (typeof value === "object" && value !== null)
        return value instanceof Date
            ? "@" + +value
            : "#" + JSON.stringify(value);
    return "," + value;
}

/** @param {unknown} key */
export default function facetKey(key) {
    if (!Array.isArray(key)) return JSON.stringify(key);
    let id = "";
    for (const value of key) id += encodeKeyPart(value);
    return id;
}
