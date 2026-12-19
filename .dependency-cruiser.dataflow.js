const engine = "^packages/core/src/data/columnar/";
const engineModules = [
    engine,
    String.raw`^packages/core/src/utils/(?:radixSort|specError)\.js$`,
];
const adapters = String.raw`^packages/core/src/data/(?:columnarOperators|columnarViewBinding|runDataTransforms|worker/(?:region|tableRunner))\.js$`;
const tests = [String.raw`\.test\.[^/]+$`, "/(?:tests|__tests__)/"];

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
    forbidden: [
        {
            name: "dataflow-runtime-is-host-independent",
            severity: "error",
            comment: "Pass host values and services through the Core binding.",
            from: { path: engineModules, pathNot: tests },
            to: {
                path: "^packages/",
                pathNot: engineModules,
                dependencyTypesNot: ["type-only"],
            },
        },
        {
            name: "dataflow-execution-is-owned-by-adapters",
            severity: "error",
            comment: "Use the data readout or shared block and field helpers.",
            from: {
                path: "^packages/(?:core|app)/src/",
                pathNot: [engine, adapters, ...tests],
            },
            to: {
                path:
                    engine + String.raw`(?:graph\.js$|index\.js$|transforms/)`,
                dependencyTypesNot: ["type-only"],
            },
        },
    ],
    options: {
        includeOnly: "^packages/",
        exclude: "(^|/)node_modules/",
        enhancedResolveOptions: {
            exportsFields: ["exports"],
            conditionNames: ["import", "require", "node", "default"],
        },
    },
};
