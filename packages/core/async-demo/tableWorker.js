import "@genome-spy/core/worker";

// Simulate a slow worker without delaying the page or changing Core.
const processRequest = globalThis.onmessage;
/** @param {MessageEvent} event */
globalThis.onmessage = (event) => {
    const delay = event.data.delay;
    if (delay)
        globalThis.setTimeout(
            () => processRequest.call(globalThis, event),
            delay
        );
    else processRequest.call(globalThis, event);
};
