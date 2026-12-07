/**
 * Sorts nonnegative safe integer keys using 11-bit digits.
 * May modify the input; returns a sorted ordinary array.
 *
 * @param {number[]} arr
 * @returns {number[]}
 */
export default function radixSort(arr) {
    const n = arr.length;
    let max = 0;
    let sorted = true;

    for (let i = 0; i < n; i++) {
        const value = arr[i];
        if (value > max) {
            max = value;
        }
        if (i && value < arr[i - 1]) {
            sorted = false;
        }
    }

    if (sorted) {
        return arr;
    }

    /** @type {number[] | Float64Array} */
    let values = arr;

    /** @type {number[] | Float64Array} */
    let buffer = new Float64Array(n);

    const counts = new Uint32Array(2048);

    for (let shift = 0; shift < 53 && 2 ** shift <= max; shift += 11) {
        counts.fill(0);

        for (let i = 0; i < n; i++) {
            counts[getDigit(values[i], shift)]++;
        }

        let total = 0;
        for (let i = 0; i < counts.length; i++) {
            const count = counts[i];
            counts[i] = total;
            total += count;
        }

        for (let i = 0; i < n; i++) {
            const value = values[i];
            buffer[counts[getDigit(value, shift)]++] = value;
        }

        [values, buffer] = [buffer, values];
    }

    // Reuse the input array when the last pass finishes in typed scratch.
    if (values !== arr) {
        for (let i = 0; i < n; i++) {
            arr[i] = values[i];
        }
    }

    return arr;
}

/**
 * The 11-bit digit starting at bit 22 crosses the 32-bit bitwise boundary.
 * Division by a power of two preserves every safe-integer digit.
 *
 * @param {number} value
 * @param {number} shift
 */
function getDigit(value, shift) {
    return shift < 22
        ? (value >>> shift) & 0x7ff
        : Math.floor(value / 2 ** shift) & 0x7ff;
}

/**
 * Returns a stable permutation of positions without modifying the input.
 * Uses 11-bit digits and four-byte positions; keys retain safe-integer precision.
 *
 * @param {ArrayLike<number>} arr Nonnegative safe integer keys
 * @param {boolean} [descending]
 * @returns {Uint32Array}
 */
export function radixSortIntoLookupArray(arr, descending = false) {
    const n = arr.length;
    let indexes = new Uint32Array(n);
    let max = 0;
    let sorted = true;
    let previous = descending ? Infinity : -Infinity;

    for (let i = 0; i < n; i++) {
        indexes[i] = i;
        const value = arr[i];
        max = Math.max(max, value);
        if (descending ? value > previous : value < previous) {
            sorted = false;
        }
        previous = value;
    }

    if (sorted) {
        return indexes;
    }

    let buffer = new Uint32Array(n);
    // When the maximum is n, distinct positive ranks map directly to slots.
    // Reserve row zero's slot with n so zero still marks unwritten slots.
    // If a rank is zero or repeated, radix sort overwrites the same buffer.
    if (max === n && arr instanceof Uint32Array && arr[0] !== 0) {
        const firstSlot = descending ? n - arr[0] : arr[0] - 1;
        buffer[firstSlot] = n;
        let row = 1;
        for (; row < n; row++) {
            const rank = arr[row];
            const slot = descending ? n - rank : rank - 1;
            if (rank === 0 || buffer[slot] !== 0) break;
            buffer[slot] = row;
        }
        if (row === n) {
            buffer[firstSlot] = 0;
            return buffer;
        }
    }

    const counts = new Uint32Array(2048);
    const firstDigit = descending ? counts.length - 1 : 0;
    const endDigit = descending ? -1 : counts.length;
    const step = descending ? -1 : 1;

    for (let shift = 0; shift < 53 && 2 ** shift <= max; shift += 11) {
        counts.fill(0);

        for (let i = 0; i < n; i++) {
            counts[getDigit(arr[indexes[i]], shift)]++;
        }

        let total = 0;
        for (let i = firstDigit; i !== endDigit; i += step) {
            const count = counts[i];
            counts[i] = total;
            total += count;
        }

        // Forward scatter keeps equal keys in their current physical order.
        for (let i = 0; i < n; i++) {
            const index = indexes[i];
            buffer[counts[getDigit(arr[index], shift)]++] = index;
        }

        [indexes, buffer] = [buffer, indexes];
    }

    return indexes;
}
