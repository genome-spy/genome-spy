import { debounce } from "../../../utils/debounce.js";

/**
 * Recompute the window on the next frame, then let the source decide
 * whether a cache miss needs a delayed fetch.
 * @param {import("../dataSource.js").default & {ensureViewportData(): void}} source
 * @param {(deferFetch: boolean) => Promise<void>} refresh
 * @param {() => number} delay
 */
export default function createTileScheduler(source, refresh, delay) {
    const { context } = source.view;
    const fetch = debounce(() => refresh(false), delay, false);
    const onFrame = () => {
        void refresh(true);
    };
    source.registerDisposer(() => {
        context.animator.cancelTransition(onFrame);
        fetch.cancel();
    });

    let listening = false;
    return {
        /** @param {import("../../../scales/scaleResolution.js").default[]} scales */
        activate(scales) {
            if (listening) return;
            listening = true;
            const update = () => source.ensureViewportData();
            for (const scale of scales) {
                scale.addEventListener("domain", update);
                source.registerDisposer(() =>
                    scale.removeEventListener("domain", update)
                );
            }
            context.addBroadcastListener("layoutComputed", update);
            source.registerDisposer(() =>
                context.removeBroadcastListener("layoutComputed", update)
            );
        },
        requestFrame() {
            if (source.disposed) return;
            fetch.cancel();
            context.animator.requestTransition(onFrame);
        },
        fetch,
    };
}
