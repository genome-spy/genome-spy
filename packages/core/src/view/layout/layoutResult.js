import { withMeasurements } from "./measure.js";
import { withPresentation } from "./rectangle.js";
import ViewRenderingContext from "../renderingContext/viewRenderingContext.js";
import {
    clipViewBounds,
    mapClipBounds,
    normalizeClipOptions,
    viewBoundsSources,
} from "../renderingContext/clipOptions.js";

/** @typedef {import("../view.js").default} View */
/** @typedef {import("../../marks/mark.js").default} Mark */
/** @typedef {import("../../types/rendering.js").RenderingOptions} RenderingOptions */
/** @typedef {import("../renderingContext/viewRenderingContext.js").SampleFacetBatchBounds} SampleFacetBatchBounds */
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

    /** @type {Set<View>} */
    #presenters;

    /**
     * @param {LayoutCommand[]} commands
     * @param {Set<View>} presenters
     */
    constructor(commands, presenters) {
        this.#commands = commands;
        this.#presenters = presenters;
    }

    /** @template T @param {() => T} draw @returns {T} */
    present(draw) {
        return withPresentation(() => {
            for (const view of this.#presenters) view.preparePresentation?.();
            return draw();
        });
    }

    /**
     * Materializes presentation in an export-owned layout before live state
     * is restored. Returns the cleanup for the captured placement sources.
     */
    freezePresentation() {
        /** @type {Map<import("./placementSource.js").default, import("./placementSource.js").default>} */
        const sources = new Map();
        this.present(() => {
            for (const command of this.#commands) {
                if (command.type === "pushView") {
                    command.coords = command.coords.snapshot();
                }
                if (command.type !== "renderMark") continue;

                const { options } = command;
                if (options.clip) {
                    const { rect, clipX, clipY } = options.clip;
                    options.clip = { rect: rect.snapshot(), clipX, clipY };
                }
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
                    if (!sources.has(source))
                        sources.set(source, source.capture());
                    options.placement.source = sources.get(source);
                }
            }
        });
        this.#presenters.clear();
        return () => {
            for (const source of sources.values()) source.dispose();
        };
    }

    /**
     * Map command rectangles and the first placement used by bounds queries.
     * @param {(owner: object, rect: import("./rectangle.js").default, kind?: number) => import("./rectangle.js").default} map
     * @param {boolean} [publish]
     */
    mapMotionBounds(map, publish = false) {
        /** @type {{ from: SampleFacetBatchBounds, to: SampleFacetBatchBounds } | undefined} */
        let batch;
        const batches = [];
        /** @type {typeof map} */
        const mapCoords = (owner, rect, kind) =>
            batch?.from.coords === rect
                ? batch.to.coords
                : map(owner, rect, kind);
        /** @param {View | Mark} owner @param {import("../../types/rendering.js").ClipOptions} clip */
        const mapClip = (owner, clip) =>
            mapClipBounds(clip, ({ rect, clipX, clipY }) =>
                batch?.from.clipRect === rect
                    ? batch.to.clipRect
                    : map(owner, rect, Number(clipX) + 2 * Number(clipY))
            );
        for (const command of this.#commands) {
            if (command.type === "beginSampleFacetBatch") {
                batches.push(batch);
                if (command.bounds) {
                    const from = command.bounds;
                    const { owner, coords, clipRect } = from;
                    const to = {
                        owner,
                        coords: map(owner, coords),
                        clipRect: map(owner, clipRect, 0),
                    };
                    batch = { from, to };
                    if (publish) command.bounds = to;
                }
            } else if (command.type === "endSampleFacetBatch") {
                batch = batches.pop();
            } else if (command.type === "pushView") {
                const { view, placement } = command;
                command.coords = mapCoords(view, command.coords);
                if (!placement) continue;
                const [facetId, bounds] = placement;
                const source = viewBoundsSources.get(bounds);
                const raw = mapCoords(view, source?.coords ?? bounds, 0);
                let clip = source && mapClip(view, source.clip);
                if (publish) {
                    // The destination clip may coincide with the pane even
                    // while its presented bounds are still inset.
                    if (
                        !source &&
                        batch?.from.coords === bounds &&
                        batch.from.clipRect === bounds &&
                        batch.to.clipRect !== raw
                    ) {
                        clip = {
                            rect: batch.to.clipRect,
                            clipX: true,
                            clipY: true,
                        };
                    }
                    const presented = clipViewBounds(raw, clip);
                    placement[1] = presented;
                    view.facetCoords.set(facetId, presented);
                }
            } else if (command.type === "renderMark" && command.options.clip) {
                command.options.clip = mapClip(
                    command.mark,
                    command.options.clip
                );
            }
        }
    }

    /** @param {(mark: Mark) => boolean} predicate */
    hasMark(predicate) {
        return this.#commands.some(
            (command) =>
                command.type === "renderMark" && predicate(command.mark)
        );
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
        this.present(() => {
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
        });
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

    /** @type {Set<View>} */
    #recordedViews = new Set();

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

    /** @override @param {SampleFacetBatchBounds} [bounds] */
    beginSampleFacetBatch(bounds) {
        this.#sampleFacetBatchDepth++;
        this.#commands.push({ type: "beginSampleFacetBatch", bounds });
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
        const placement = this.#recordedViews.has(view)
            ? undefined
            : view.facetCoords.entries().next().value;
        this.#recordedViews.add(view);
        this.#commands.push({ type: "pushView", view, coords, placement });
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
    const clip = normalizeClipOptions(options);
    if (clip) snapshot.clip = { ...clip };
    delete snapshot.clipRect;
    return snapshot;
}

/**
 * @typedef {
 *   | { type: "beginSampleFacetBatch", bounds?: SampleFacetBatchBounds }
 *   | { type: "endSampleFacetBatch" }
 *   | { type: "pushView", view: View, coords: import("./rectangle.js").default, placement?: [unknown, import("./rectangle.js").default] }
 *   | { type: "popView", view: View }
 *   | { type: "renderMark", mark: Mark, options: RenderingOptions }
 * } LayoutCommand
 */
