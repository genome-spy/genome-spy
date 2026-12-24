/**
 * Give a table its own relation handle. The spec host binds that handle in the
 * named-data scope and checks source eligibility during elaboration.
 * @param {{dataset: string}} spec
 * @returns {import("../graph.js").Operator}
 */
export function createPublish({ dataset }) {
    return {
        name: `publish ${dataset}`,
        fieldOrigin: () => "input",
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
