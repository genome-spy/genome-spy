import { gpuLabel } from "../../../utils/gpuLabel.js";

/** @typedef {import("../../../index.d.ts").SharedSeriesColumn} SharedSeriesColumn */
/** @typedef {import("../../../index.d.ts").SharedSeriesInput} Source */
/** @typedef {Exclude<Source, import("../../../index.d.ts").Float32SeriesSource>} ArraySource */
/** @typedef {{group: SharedSeriesGroup, slot: number, bytes: 1 | 2 | 4, type: "f32" | "u32"}} Column */

/** @type {WeakMap<object, Column>} */
const columns = new WeakMap();

/** @param {unknown} value @returns {value is SharedSeriesColumn} */
export function isSharedSeriesColumn(value) {
    return typeof value === "object" && value !== null && columns.has(value);
}

/** @param {unknown} value */
export function getSharedSeriesColumn(value) {
    return isSharedSeriesColumn(value) ? columns.get(value) : undefined;
}

/** @param {Source} source */
function describeSource(source) {
    if (source instanceof Uint8Array)
        return {
            ArrayType: Uint8Array,
            count: source.length,
            type: /** @type {const} */ ("u32"),
            bytes: /** @type {const} */ (1),
        };
    if (source instanceof Uint16Array)
        return {
            ArrayType: Uint16Array,
            count: source.length,
            type: /** @type {const} */ ("u32"),
            bytes: /** @type {const} */ (2),
        };
    if (source instanceof Uint32Array)
        return {
            ArrayType: Uint32Array,
            count: source.length,
            type: /** @type {const} */ ("u32"),
            bytes: /** @type {const} */ (4),
        };
    if (
        source instanceof Float32Array ||
        typeof source?.writeTo === "function"
    ) {
        return {
            ArrayType: Float32Array,
            count:
                source instanceof Float32Array ? source.length : source.count,
            type: /** @type {const} */ ("f32"),
            bytes: /** @type {const} */ (4),
        };
    }
    throw new Error(
        "Shared series requires a scalar typed array or a synchronous f32 source."
    );
}

/** @param {Source} source @param {ArraySource} target */
function fillColumn(source, target) {
    if (ArrayBuffer.isView(source)) {
        target.set(source);
    } else if (
        source.writeTo(/** @type {Float32Array} */ (target)) !== undefined
    ) {
        throw new Error(
            "A shared series writer must fill its target synchronously and return undefined."
        );
    }
}

class SharedSeriesGroup {
    /** @type {import("../../../renderer.js").Renderer | undefined} */
    renderer;

    /** @type {((group: SharedSeriesGroup) => void) | undefined} */
    onDestroy;

    /** @type {GPUBuffer | undefined} */
    buffer;

    /** @type {Map<string, SharedSeriesColumn>} */
    #tokens = new Map();

    #users = 0;
    released = false;

    /**
     * @param {import("../../../renderer.js").Renderer} renderer
     * @param {Array<[string, Source]>} inputs
     * @param {ReturnType<typeof describeSource>[]} formats
     * @param {number[]} offsets
     * @param {number} size
     * @param {(group: SharedSeriesGroup) => void} onDestroy
     */
    constructor(renderer, inputs, formats, offsets, size, onDestroy) {
        this.renderer = renderer;
        this.inputs = inputs.map(([, source]) => source);
        this.formats = formats;
        this.offsets = offsets;
        this.count = formats[0].count;
        this.size = size;
        this.layoutKey = formats
            .map(({ type, bytes }) => type + bytes)
            .join(",");
        this.onDestroy = onDestroy;

        for (let slot = 0; slot < inputs.length; slot++) {
            const token = /** @type {SharedSeriesColumn} */ (Object.freeze({}));
            const { type, bytes } = formats[slot];
            columns.set(token, { group: this, slot, type, bytes });
            this.#tokens.set(inputs[slot][0], token);
        }
    }

    /** @param {string} name */
    column(name) {
        const token = this.#tokens.get(name);
        if (!token || this.released || !this.renderer)
            throw new Error(`Unavailable shared series column "${name}".`);
        this.renderer._assertAlive();
        return token;
    }

    /** @param {number} slot */
    materialize(slot) {
        const source = this.inputs[slot];
        if (ArrayBuffer.isView(source)) return source;
        const values = new Float32Array(this.count);
        fillColumn(source, values);
        return values;
    }

    upload() {
        if (this.buffer) return this.buffer;
        const renderer = this.renderer;
        if (!renderer) throw new Error("Shared series was released.");
        renderer._assertAlive();
        const buffer = renderer.device.createBuffer({
            label: gpuLabel("renderer", "shared series"),
            size: this.size,
            usage: GPUBufferUsage.STORAGE,
            mappedAtCreation: true,
        });

        try {
            const storage = buffer.getMappedRange();
            new Uint32Array(storage, 0, this.offsets.length).set(this.offsets);
            for (let slot = 0; slot < this.inputs.length; slot++) {
                const { ArrayType } = this.formats[slot];
                fillColumn(
                    this.inputs[slot],
                    new ArrayType(storage, this.offsets[slot] * 4, this.count)
                );
            }
            buffer.unmap();
        } catch (error) {
            buffer.destroy();
            throw error;
        }
        this.buffer = buffer;
        return buffer;
    }

    retain() {
        this.#users++;
    }

    drop() {
        this.#users--;
        if (this.#users === 0 && this.released) this.destroy();
    }

    release() {
        if (this.released) return;
        this.released = true;
        if (this.#users === 0) this.destroy();
    }

    destroy() {
        if (!this.renderer) return;
        this.buffer?.destroy();
        this.buffer = undefined;
        this.released = true;
        this.inputs = [];
        this.#tokens.clear();
        this.renderer = undefined;
        this.onDestroy?.(this);
        this.onDestroy = undefined;
    }
}

/**
 * @template {string} K
 * @param {import("../../../renderer.js").Renderer} renderer
 * @param {Readonly<Record<K, Source>>} data
 * @param {(group: SharedSeriesGroup) => void} onDestroy
 * @returns {import("../../../index.d.ts").SharedSeries<K> | undefined}
 */
export function createSharedSeries(renderer, data, onDestroy) {
    const inputs = /** @type {Array<[string, Source]>} */ (
        Object.entries(data)
    );
    if (!inputs.length)
        throw new Error("A shared series group requires at least one column.");
    const formats = inputs.map(([, source]) => describeSource(source));
    const { count } = formats[0];
    if (
        !Number.isSafeInteger(count) ||
        count <= 0 ||
        formats.some((format) => format.count !== count)
    ) {
        throw new Error(
            "Shared series columns must have the same positive row count."
        );
    }
    // A word-offset table allows compatible replacements of different lengths
    // without rebuilding the shader, even with mixed packed element widths.
    let words = inputs.length;
    const offsets = formats.map(({ bytes }) => {
        const offset = words;
        words += Math.ceil((count * bytes) / 4);
        return offset;
    });
    const size = words * 4;
    const { maxBufferSize, maxStorageBufferBindingSize } =
        renderer.device.limits;
    if (size > Math.min(maxBufferSize, maxStorageBufferBindingSize)) return;
    const group = renderer._ownResource(
        new SharedSeriesGroup(
            renderer,
            inputs,
            formats,
            offsets,
            size,
            onDestroy
        )
    );
    return Object.freeze({
        count,
        column: /** @param {K} name */ (name) => group.column(name),
        release: () => group.release(),
    });
}
