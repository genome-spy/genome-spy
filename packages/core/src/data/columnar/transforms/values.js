import { physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";

/** @typedef {string | number | boolean} Scalar */

/**
 * Publish the selected leaves in table order and pass the input through.
 * @param {Pick<import("../../../spec/transform.js").ValuesParams, "field">} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createValues({ field }, locate = fieldPath) {
    const path = locate(field, "field");
    return {
        name: "values",
        run: (table) => table,
        output: {
            initial: Object.freeze([]),
            read(table) {
                /** @type {Scalar[]} */
                const values = [];
                for (const { blocks } of table) {
                    for (const block of blocks) {
                        const read = bindField(block, path);
                        for (
                            let i = 0, count = rowCount(block);
                            i < count;
                            i++
                        ) {
                            const value = read(physicalIndex(block, i));
                            if (
                                typeof value !== "string" &&
                                typeof value !== "boolean" &&
                                !(
                                    typeof value === "number" &&
                                    Number.isFinite(value)
                                )
                            ) {
                                throw new Error(
                                    `The values transform requires a scalar field: "${field}".`
                                );
                            }
                            values.push(value);
                        }
                    }
                }
                return Object.freeze(values);
            },
            /** @type {(left: readonly Scalar[], right: readonly Scalar[]) => boolean} */
            equals(left, right) {
                return (
                    left.length === right.length &&
                    left.every((value, index) => value === right[index])
                );
            },
        },
    };
}
