/**
 * Give a table its own relation handle. The spec host binds that handle in the
 * named-data scope and checks source eligibility during elaboration.
 * @param {Pick<import("../../../spec/transform.js").PublishParams, "dataset">} spec
 * @returns {import("../operator.js").Operator}
 */
export function createPublish({ dataset }) {
    return {
        name: `publish ${dataset}`,
        inputField: (field) => field,
        run(table) {
            if (table.some(({ key }) => key !== null)) {
                throw new Error(
                    `Published dataset "${dataset}" must be an unpartitioned table.`
                );
            }
            return table;
        },
    };
}
