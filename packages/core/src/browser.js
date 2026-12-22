import workerUrl from "./worker.js?worker&url";

import { GenomeSpy as Core } from "./index.js";
import { createEmbed } from "./embedFactory.js";

export * from "./index.js";

// Following JBrowse 2's experience with bundlers, leave worker creation to
// the host for source and UMD entries. Only this prebuilt ES bundle supplies
// a default factory for both APIs. See docs/architecture/views-and-dataflow.md.
export class GenomeSpy extends Core {
    /** @param {ConstructorParameters<typeof Core>} args */
    constructor(...args) {
        const [container, spec, options] = args;
        super(container, spec, {
            ...options,
            dataflowWorkerFactory:
                options?.dataflowWorkerFactory ?? createDataflowWorker,
        });
    }
}
export const embed = /* @__PURE__ */ createEmbed(GenomeSpy);

/** Create a dedicated table worker alongside this ES browser bundle.
 * @returns {Worker}
 */
function createDataflowWorker() {
    const url = new URL(workerUrl, import.meta.url);
    const options = /** @type {const} */ ({ type: "module" });
    if (url.origin === location.origin) return new Worker(url, options);

    // CDN modules need a same-origin entry. The module import still obeys CORS.
    const source = "import " + JSON.stringify(url.href);
    const entry = URL.createObjectURL(
        new Blob([source], { type: "text/javascript" })
    );
    try {
        return new Worker(entry, options);
    } finally {
        URL.revokeObjectURL(entry);
    }
}
