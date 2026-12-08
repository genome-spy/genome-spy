/** @typedef {NonNullable<import("../../types/embedApi.js").DataLoadingEntry["activity"]>} Activity */

const revealDelay = 500;
const updateInterval = 100;

/**
 * Meter the stream consumed by the body reader. Fetch can decode HTTP
 * content codings, and CORS can hide the header that describes the coding.
 *
 * @template T
 * @param {Response} response
 * @param {number} startedAt
 * @param {AbortSignal} signal
 * @param {(activity: Activity) => void} report
 * @param {(response: Response) => Promise<T>} read
 * @returns {Promise<T>}
 */
export async function readDownload(response, startedAt, signal, report, read) {
    const length = response.headers.get("content-length");
    const total = Number(length);

    // A readable exposure list lets us distinguish an absent coding from a hidden header.
    const encodingVisible =
        response.type === "basic" ||
        (response.type === "cors" &&
            response.headers
                .get("access-control-expose-headers")
                ?.split(",")
                .some(
                    (name) => name.trim().toLowerCase() === "content-encoding"
                ));
    if (
        !encodingVisible ||
        response.headers.has("content-encoding") ||
        !response.body ||
        !length ||
        !/^\d+$/.test(length) ||
        !Number.isSafeInteger(total) ||
        total <= 0
    ) {
        return read(response);
    }

    let received = 0;
    let nextUpdate = startedAt + revealDelay;
    let lastPercent = -1;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;

    function publish() {
        timer = undefined;
        if (signal.aborted || received >= total) return;

        const percent = Math.floor((received / total) * 100);
        if (percent === lastPercent) return;

        lastPercent = percent;
        nextUpdate = performance.now() + updateInterval;
        report({ phase: "download", bytes: { received, total } });
    }

    const stream = response.body.pipeThrough(
        new TransformStream({
            transform(chunk, controller) {
                received += chunk.byteLength;
                if (received > total && lastPercent >= 0) {
                    lastPercent = -1;
                    if (!signal.aborted) report({ phase: "download" });
                } else if (
                    received > 0 &&
                    received < total &&
                    timer === undefined
                ) {
                    const delay = nextUpdate - performance.now();
                    if (delay > 0) {
                        timer = setTimeout(publish, Math.ceil(delay));
                    } else {
                        publish();
                    }
                }
                controller.enqueue(chunk);
            },
        })
    );

    try {
        return await read(new Response(stream, { headers: response.headers }));
    } finally {
        clearTimeout(timer);
    }
}
