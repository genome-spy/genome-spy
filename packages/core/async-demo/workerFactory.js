/* global Worker, URL */

// The application owns this URL so its bundler sees the worker entry.
export function workerFactory() {
    return new Worker(new URL("./tableWorker.js", import.meta.url), {
        type: "module",
    });
}
