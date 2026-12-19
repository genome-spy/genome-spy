import workerUrl from "./worker.js?worker&url";

export * from "./index.js";

/** Create a dedicated table worker alongside this ES browser bundle.
 * @experimental
 * @returns {Worker}
 */
export function createDataflowWorker() {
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
