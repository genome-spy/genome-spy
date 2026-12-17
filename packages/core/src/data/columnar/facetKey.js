/**
 * Length-prefix strings to keep delimiters unambiguous. JSON would collapse
 * undefined and non-finite numbers into null and dates into ISO strings.
 * @param {unknown} key
 */
export default function facetKey(key) {
    if (!Array.isArray(key)) return JSON.stringify(key);
    let id = "";
    for (const value of key) {
        if (typeof value === "string") id += `:${value.length}:${value}`;
        else if (typeof value === "object" && value !== null) {
            id +=
                value instanceof Date
                    ? "@" + +value
                    : "#" + JSON.stringify(value);
        } else id += "," + value;
    }
    return id;
}
