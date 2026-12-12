import { gpuLabel } from "../../../utils/gpuLabel.js";
import {
    buildPackedSeriesLayout,
    packSeriesArrays,
} from "./packedSeriesLayout.js";

/** @typedef {import("../../../index.d.ts").SharedSeriesColumn} SharedSeriesColumn */
/** @typedef {import("../../../index.d.ts").SharedSeriesInput} Source */
/** @typedef {import("./packedSeriesLayout.js").PackedSeriesLayoutEntry} Entry */
/** @typedef {{group: SharedSeriesGroup, entry: Entry}} Column */

/** @type {WeakMap<object, Column>} */
const columns = new WeakMap();

/** @param {unknown} value */
export function getSharedSeriesColumn(value) {
    return typeof value === "object" && value !== null
        ? columns.get(value)
        : undefined;
}

class SharedSeriesGroup {
    #users = 1;
    released = false;

    /**
     * @param {import("../../../renderer.js").Renderer} renderer
     * @param {GPUBuffer} buffer
     * @param {number} count
     */
    constructor(renderer, buffer, count) {
        this.renderer = /** @type {typeof renderer | undefined} */ (renderer);
        this.buffer = /** @type {GPUBuffer | undefined} */ (buffer);
        this.count = count;
    }

    retain() {
        this.#users++;
    }

    drop() {
        if (--this.#users === 0) this.destroy();
    }

    destroy() {
        this.buffer?.destroy();
        this.renderer?._disownResource(this);
        this.buffer = this.renderer = undefined;
    }
}

/**
 * @template {string} K
 * @param {import("../../../renderer.js").Renderer} renderer
 * @param {Readonly<Record<K, Source>>} data
 * @returns {import("../../../index.d.ts").SharedSeries<K> | undefined}
 */
export function createSharedSeries(renderer, data) {
    const inputs = /** @type {Array<[K, Source]>} */ (Object.entries(data));
    const count = inputs[0]?.[1].length;
    if (!count || inputs.some(([, source]) => source.length !== count)) {
        throw new Error(
            "Shared series columns must have the same positive row count."
        );
    }
    const channels = Object.fromEntries(
        inputs.map(([name, data]) => [
            name,
            {
                data,
                type: /** @type {"f32" | "u32"} */ (
                    data instanceof Float32Array ? "f32" : "u32"
                ),
                components: /** @type {const} */ (1),
            },
        ])
    );
    const layout = buildPackedSeriesLayout(channels, {});
    const size = count * layout.stride * 4;
    const { maxBufferSize, maxStorageBufferBindingSize } =
        renderer.device.limits;
    if (size > Math.min(maxBufferSize, maxStorageBufferBindingSize)) return;

    const buffer = renderer.device.createBuffer({
        label: gpuLabel("renderer", "shared series"),
        size,
        usage: GPUBufferUsage.STORAGE,
        mappedAtCreation: true,
    });
    try {
        packSeriesArrays({
            channels,
            layout,
            count,
            words: new Uint32Array(buffer.getMappedRange()),
        });
        buffer.unmap();
    } catch (error) {
        buffer.destroy();
        throw error;
    }

    const group = renderer._ownResource(
        new SharedSeriesGroup(renderer, buffer, count)
    );
    const tokens = new Map(
        inputs.map(([name]) => {
            const token = /** @type {SharedSeriesColumn} */ (Object.freeze({}));
            columns.set(token, { group, entry: layout.entries.get(name) });
            return [name, token];
        })
    );
    return Object.freeze({
        count,
        column(/** @type {K} */ name) {
            group.renderer?._assertAlive();
            const token = tokens.get(name);
            if (!token || group.released || !group.renderer) {
                throw new Error(`Unavailable shared series column "${name}".`);
            }
            return token;
        },
        release() {
            if (group.released) return;
            group.released = true;
            tokens.clear();
            group.drop();
        },
    });
}
