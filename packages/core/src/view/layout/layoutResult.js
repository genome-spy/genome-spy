import { withMeasurements } from "./measure.js";
import { withPresentation } from "./rectangle.js";
import ViewRenderingContext from "../renderingContext/viewRenderingContext.js";

/** @typedef {import("../view.js").default} View */
/** @typedef {import("../../marks/mark.js").default} Mark */
/** @typedef {import("../../types/rendering.js").RenderingOptions} RenderingOptions */
/** @typedef {{coords: import("./rectangle.js").default, options: RenderingOptions}} MarkOccurrence */

/**
 * Performs one complete view traversal and returns its ordered semantic output.
 *
 * @param {View} viewRoot
 * @param {import("./rectangle.js").default} coords
 * @param {{
 *     devicePixelRatio?: number,
 *     renderingOptions?: RenderingOptions,
 * }} [options]
 */
export function createLayoutResult(
    viewRoot,
    coords,
    { devicePixelRatio = 1, renderingOptions = {} } = {}
) {
    const recorder = new LayoutRecorder(devicePixelRatio);
    withMeasurements(() =>
        viewRoot.arrange(recorder, coords, renderingOptions)
    );
    return recorder.complete();
}

/**
 * Completed ordered output of one view layout traversal.
 */
export default class LayoutResult {
    /** @type {LayoutCommand[]} */
    #commands;

    /**
     * @param {LayoutCommand[]} commands
     * @param {Set<View>} presenters
     */
    constructor(commands, presenters) {
        this.#commands = commands;
        this.presenters = presenters;
    }

    /** @template T @param {() => T} draw @returns {T} */
    present(draw) {
        return withPresentation(() => {
            for (const view of this.presenters) view.preparePresentation?.();
            return draw();
        });
    }

    /**
     * Copies the numeric geometry needed after an asynchronous export boundary.
     * The captured placement sources share their immutable published arrays.
     */
    capturePresentation() {
        /** @type {Map<import("./placementSource.js").default, import("./placementSource.js").default>} */
        const sources = new Map();
        const commands = this.present(() =>
            this.#commands.map((command) => {
                if (command.type === "pushView") {
                    return { ...command, coords: command.coords.snapshot() };
                }
                if (command.type !== "renderMark") return command;

                const options = snapshotRenderingOptions(command.options);
                if (options.clip)
                    options.clip.rect = options.clip.rect.snapshot();
                if (options.clipRect)
                    options.clipRect = options.clipRect.snapshot();
                if (options.sampleFacetRenderingOptions) {
                    const { location, size } =
                        options.sampleFacetRenderingOptions.locSize;
                    options.sampleFacetRenderingOptions.locSize = {
                        location,
                        size,
                    };
                }
                if (options.placement) {
                    const source = options.placement.source;
                    let captured = sources.get(source);
                    if (!captured) {
                        captured = source.capture();
                        sources.set(source, captured);
                    }
                    options.placement.source = captured;
                }
                return { ...command, options };
            })
        );
        return {
            layout: new LayoutResult(commands, new Set()),
            dispose: () => {
                for (const source of sources.values()) source.dispose();
            },
        };
    }

    /** @param {(mark: Mark) => boolean} include */
    getMarkOccurrences(include) {
        /** @type {Map<Mark, MarkOccurrence[]> | undefined} */
        let occurrences;
        const coords = [];
        for (const command of this.#commands) {
            if (command.type === "pushView") coords.push(command.coords);
            else if (command.type === "popView") coords.pop();
            else if (command.type === "renderMark" && include(command.mark)) {
                occurrences ??= new Map();
                if (!occurrences.has(command.mark))
                    occurrences.set(command.mark, []);
                occurrences.get(command.mark).push({
                    coords: coords.at(-1),
                    options: command.options,
                });
            }
        }
        return occurrences;
    }

    /**
     * Replays the completed layout into a rendering context.
     *
     * @param {ViewRenderingContext} context
     */
    collectRenderCommands(context) {
        this.present(() => this.#collect(context));
    }

    /** @param {ViewRenderingContext} context */
    #collect(context) {
        for (const command of this.#commands) {
            switch (command.type) {
                case "beginSampleFacetBatch":
                    context.beginSampleFacetBatch();
                    break;
                case "endSampleFacetBatch":
                    context.endSampleFacetBatch();
                    break;
                case "pushView":
                    context.pushView(command.view, command.coords);
                    break;
                case "popView":
                    context.popView(command.view);
                    break;
                case "renderMark":
                    context.renderMark(command.mark, command.options);
                    break;
                default:
                    throw new Error("Unknown layout command");
            }
        }
    }
}

/** Records one synchronous view traversal. */
class LayoutRecorder extends ViewRenderingContext {
    /** @type {LayoutCommand[]} */
    #commands = [];

    /** @type {View[]} */
    #viewStack = [];

    /** @type {Set<View>} */
    #presenters = new Set();

    #sampleFacetBatchDepth = 0;

    /** @type {number} */
    #devicePixelRatio;

    /** @param {number} devicePixelRatio */
    constructor(devicePixelRatio) {
        super({});
        this.#devicePixelRatio = devicePixelRatio;
    }

    /** @override */
    getDevicePixelRatio() {
        return this.#devicePixelRatio;
    }

    /** @override */
    beginSampleFacetBatch() {
        this.#sampleFacetBatchDepth++;
        this.#commands.push({ type: "beginSampleFacetBatch" });
    }

    /** @override */
    endSampleFacetBatch() {
        if (this.#sampleFacetBatchDepth == 0) {
            throw new Error("Unbalanced sample facet batch scope");
        }

        this.#sampleFacetBatchDepth--;
        this.#commands.push({ type: "endSampleFacetBatch" });
    }

    /**
     * @param {View} view
     * @param {import("./rectangle.js").default} coords
     * @override
     */
    pushView(view, coords) {
        if (view.preparePresentation) this.#presenters.add(view);
        this.#viewStack.push(view);
        this.#commands.push({ type: "pushView", view, coords });
    }

    /** @param {View} view @override */
    popView(view) {
        if (this.#viewStack.pop() !== view) {
            throw new Error("Unbalanced view scope");
        }

        this.#commands.push({ type: "popView", view });
    }

    /**
     * @param {Mark} mark
     * @param {RenderingOptions} options
     * @override
     */
    renderMark(mark, options) {
        if (this.#viewStack.length == 0) {
            throw new Error("A mark must be inside a view scope");
        }

        this.#commands.push({
            type: "renderMark",
            mark,
            options: snapshotRenderingOptions(options),
        });
    }

    /** @returns {LayoutResult} */
    complete() {
        if (this.#viewStack.length > 0) {
            throw new Error("Unclosed view scope");
        }
        if (this.#sampleFacetBatchDepth > 0) {
            throw new Error("Unclosed sample facet batch scope");
        }

        return new LayoutResult(this.#commands, this.#presenters);
    }
}

/**
 * Isolates mutable pass-specific options while preserving live geometry.
 *
 * @param {RenderingOptions} options
 * @returns {RenderingOptions}
 */
function snapshotRenderingOptions(options) {
    const snapshot = { ...options };
    if (options.sampleFacetRenderingOptions) {
        snapshot.sampleFacetRenderingOptions = {
            ...options.sampleFacetRenderingOptions,
        };
    }
    if (options.placement) {
        snapshot.placement = { ...options.placement };
    }
    if (options.clip) {
        snapshot.clip = { ...options.clip };
    }
    return snapshot;
}

/**
 * @typedef {
 *   | { type: "beginSampleFacetBatch" }
 *   | { type: "endSampleFacetBatch" }
 *   | { type: "pushView", view: View, coords: import("./rectangle.js").default }
 *   | { type: "popView", view: View }
 *   | { type: "renderMark", mark: Mark, options: RenderingOptions }
 * } LayoutCommand
 */
