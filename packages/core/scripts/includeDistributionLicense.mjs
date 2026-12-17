import { readFile } from "node:fs/promises";

/** @returns {import("vite").Plugin} */
export default function includeDistributionLicense() {
    return {
        name: "include-distribution-license",
        apply: "build",
        async generateBundle() {
            const source = await readFile(
                new URL("../../../docs/license.md", import.meta.url),
                "utf8"
            );
            this.emitFile({ type: "asset", fileName: "LICENSE.md", source });
        },
    };
}
