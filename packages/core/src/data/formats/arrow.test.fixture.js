import {
    dictionary,
    int8,
    tableFromArrays,
    tableToIPC,
    utf8,
} from "@uwdata/flechette";

export function makeReplacementDictionaryStream() {
    /** @param {(string | null)[]} labels @param {number[]} positions */
    const makeStream = (labels, positions) =>
        tableToIPC(
            tableFromArrays(
                { label: labels, position: Int32Array.from(positions) },
                { types: { label: dictionary(utf8(), int8()) } }
            ),
            { format: "stream" }
        );
    const first = makeStream(["b", null, "a"], [1, 3, 5]);
    const second = makeStream(["a", "c"], [2, 4]);

    // The writer emits one vocabulary per table. Append the second stream's
    // dictionary and data messages under the original schema.
    const schemaEnd =
        8 + new DataView(second.buffer, second.byteOffset).getInt32(4, true);
    return Uint8Array.from([
        ...first.subarray(0, -8),
        ...second.subarray(schemaEnd),
    ]);
}
