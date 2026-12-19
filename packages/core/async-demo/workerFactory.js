/* global Worker, URL */

/** Keep artificial latency and message counters in the lab.
 * @param {() => number} delay
 * @param {(message:import("../src/data/worker/tableRunner.js").TableInput) => void} [onSend]
 * @param {(data:{ms:number,bytes:number,outcome:{status:string}}) => void} [onResult]
 */
export function workerFactory(delay, onSend, onResult) {
    const worker = new Worker(new URL("./tableWorker.js", import.meta.url), {
        type: "module",
    });
    const send = worker.postMessage.bind(worker);
    worker.postMessage = (message, transfer) => {
        // Register after Core installs its handler. A completion may dispatch
        // the next request before the lab updates the counters.
        if (message.recipe && onResult)
            worker.addEventListener("message", ({ data }) => onResult(data));
        onSend?.(message);
        send({ ...message, delay: delay() }, transfer);
    };
    return worker;
}
