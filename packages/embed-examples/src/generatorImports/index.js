import { embed } from "@genome-spy/core";

/**
 * @param {{start: string, end: string, endpoints?: boolean}} options
 * @returns {import("@genome-spy/core/spec/view.js").LayerSpec}
 */
function rangePlot({ start, end, endpoints = false }) {
    if (
        typeof start !== "string" ||
        typeof end !== "string" ||
        typeof endpoints !== "boolean"
    ) {
        throw new Error(
            "Provide two field names and an optional boolean endpoints flag."
        );
    }

    /** @param {string} field @returns {import("@genome-spy/core/spec/view.js").UnitSpec} */
    const dot = (field) => ({
        mark: "point",
        encoding: { x: { field, type: "quantitative" } },
    });

    return {
        width: 540,
        height: 128,
        encoding: {
            y: { field: "day", type: "nominal", axis: { title: null } },
        },
        layer: [
            {
                mark: "rule",
                encoding: {
                    x: { field: start, type: "quantitative" },
                    x2: { field: end },
                },
            },
            ...(endpoints ? [dot(start), dot(end)] : []),
        ],
    };
}

const spec = new URL("./spec.json?no-inline", import.meta.url);
await embed("#container", spec.href, {
    generators: { rangePlot },
    configs: {
        ocean: {
            point: { color: "#126963", size: 75 },
            rule: { color: "#37a89a", size: 4 },
        },
    },
});
