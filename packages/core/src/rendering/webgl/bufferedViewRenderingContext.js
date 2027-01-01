import { group } from "d3-array";

import ViewRenderingContext from "../../view/renderingContext/viewRenderingContext.js";
import { cssColorToRgba } from "../color.js";
import {
    clipOptionsEqual,
    normalizeClipOptions,
    prepareMarkClipOptionsFromClip,
} from "../../view/renderingContext/clipOptions.js";

/**
 * @typedef {object} BufferedViewRenderingOptions
 * @prop {import("./gl/webGLHelper.js").default} webGLHelper
 * @prop {import("./rendererResources.js").default} markAdapter
 * @prop {{width: number, height: number}} canvasSize Size of the canvas in logical pixels.
 * @prop {number} devicePixelRatio
 * @prop {import("twgl.js").FramebufferInfo} [framebufferInfo]
 * @prop {string | null} [clearColor] Clear color for the WebGL context,
 *      defaults to transparent black.
 * @prop {(mark: import("../../marks/mark.js").default) => boolean} [markPredicate]
 * @prop {number} [pixelOffset] Logical-pixel offset applied to WebGL marks.
 */

/**
 * @typedef {object} BufferedRenderingRequest
 * @prop {import("../../marks/mark.js").default} mark
 * @prop {import("../../view/layout/rectangle.js").default} coords
 * @prop {import("../../types/rendering.js").RenderingOptions} options
 * @prop {import("../../types/rendering.js").PlacementRenderingOptions} [placement]
 * @prop {import("../../types/rendering.js").ClipOptions} [clip]
 * @prop {import("../../types/rendering.js").ClipOptions} [cullClip]
 */

/**
 * View rendering context that buffers the actual WebGL rendering for
 * efficient animation.
 */
export default class BufferedViewRenderingContext extends ViewRenderingContext {
    /** @type {[number, number, number, number]} */
    #clearColor = [0, 0, 0, 0];

    /** @type {string | null | undefined} */
    #clearColorValue;

    /** @type {(() => void)[]} */
    #batch;

    /** @type {BufferedRenderingRequest[]} */
    #buffer = [];

    /** @type {import("twgl.js").FramebufferInfo} */
    #framebufferInfo;

    /** @type {import("./gl/webGLHelper.js").default} */
    #webGLHelper;

    /** @type {import("./rendererResources.js").default} */
    #markAdapter;

    /** @type {Set<import("./rendererResources.js").WebGLMarkEntry>} */
    #entries = new Set();

    /** @type {Set<import("../../view/view.js").default>} */
    #views = new Set();

    /** @type {(mark: import("../../marks/mark.js").default) => boolean} */
    #markPredicate;

    /** @type {import("../../view/layout/rectangle.js").default} */
    #coords = undefined;

    #dpr = 1;
    #canvasSize = { width: 0, height: 0 };

    /** @type {number | undefined} */
    #pixelOffset;

    /**
     * @param {import("../../types/rendering.js").GlobalRenderingOptions} globalOptions
     * @param {BufferedViewRenderingOptions} bufferedOptions
     */
    constructor(globalOptions, bufferedOptions) {
        super(globalOptions);

        this.#webGLHelper = bufferedOptions.webGLHelper;
        this.#markAdapter = bufferedOptions.markAdapter;
        this.#framebufferInfo = bufferedOptions.framebufferInfo;
        this.#dpr = bufferedOptions.devicePixelRatio;
        this.#canvasSize = bufferedOptions.canvasSize;
        this.#markPredicate = bufferedOptions.markPredicate ?? (() => true);
        this.#pixelOffset = bufferedOptions.pixelOffset;

        this.setClearColor(bufferedOptions.clearColor);
    }

    /** @param {string | null | undefined} value */
    setClearColor(value) {
        if (value === this.#clearColorValue) return;
        this.#clearColorValue = value;
        this.#clearColor = value == null ? [0, 0, 0, 0] : cssColorToRgba(value);
    }

    getDevicePixelRatio() {
        return this.#dpr;
    }

    /**
     * Must be called when a view layout placement is entered
     *
     * @param {import("../../view/view.js").default} view
     * @param {import("../../view/layout/rectangle.js").default} coords View coordinates
     *      inside the padding.
     * @override
     */
    pushView(view, coords) {
        this.#views.add(view);
        this.#coords = coords;
    }

    /**
     *
     * @param {import("../../marks/mark.js").default} mark
     * @param {import("../../types/rendering.js").RenderingOptions} options
     * @override
     */
    renderMark(mark, options) {
        if (!this.#markPredicate(mark)) {
            return;
        }
        if (this.globalOptions.picking && !mark.isPickingParticipant()) {
            return;
        }

        const inheritedClip = normalizeClipOptions(options);
        this.#buffer.push({
            mark,
            options,
            coords: this.#coords,
            placement: options.placement,
            clip: prepareMarkClipOptionsFromClip(
                inheritedClip,
                mark.properties.clip,
                this.#coords
            ),
            cullClip: inheritedClip,
        });
    }

    /**
     * Renders marks in an optimized order, minimizing the number of WebGL state
     * changes.
     */
    render() {
        // Track mutations may dispose guides before the replacement layout commits.
        // Retain the last image rather than resurrecting marks from the old draw list.
        for (const entry of this.#entries) {
            if (entry.ownerDisposed) return;
        }
        this.finish();

        this.#markAdapter.synchronize(this.#entries);

        if (this.#batch.length == 0) {
            return;
        }

        const gl = this.#webGLHelper.gl;
        const fbi = this.#framebufferInfo;

        if (fbi) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbi.framebuffer);
            gl.viewport(0, 0, fbi.width, fbi.height);
        } else {
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        }

        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(...this.#clearColor);
        gl.clear(gl.COLOR_BUFFER_BIT);

        for (const view of this.#views) {
            view.onBeforeRender();
        }

        this.#markAdapter.beginDrawPass();
        // Execute the batch
        for (const op of this.#batch) {
            op();
        }

        if (this.#framebufferInfo) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
    }

    finish() {
        if (
            this.#batch &&
            this.#markAdapter.hasStructuralChanges(this.#entries)
        ) {
            this.#batch = undefined;
            this.#entries.clear();
        }
        if (!this.#batch) {
            const marks = this.#buffer.map((request) => request.mark);
            this.#markAdapter.prepareMarks(marks);
            this.#markAdapter.synchronize(
                marks
                    .map((mark) => this.#markAdapter.getMarkEntry(mark))
                    .filter((entry) => entry)
            );
            this.#buildBatch();
        }
    }

    #buildBatch() {
        /**
         * Store the operations as a sequence of commands for cheap subsequent rendering.
         */
        this.#batch = [];

        /**
         * Is drawing enabled or not. As an optimization this is toggled off for invisible views.
         */
        let enabled = true;

        let viewportVisible = true;
        let orderActive = false;

        /**
         * @type {function(function():void):(function():void)}
         */
        const ifEnabled = (op) => () => {
            if (enabled) op();
        };

        /**
         * @type {function(function():void):(function():void)}
         */
        const ifEnabledAndVisible = (op) => () => {
            if (enabled && viewportVisible) op();
        };

        // We group by marks in order to minimize program changes.
        // Note: by reversing the buffer, we ensure ensure that the last instance
        // of a mark determines the order of the groups.
        const requestByMark = group(
            this.#buffer.reverse(),
            (request) => request.mark
        );

        // And reversing again to restore the original order
        for (const [mark, requests] of [...requestByMark.entries()].reverse()) {
            const entry = this.#markAdapter.getMarkEntry(mark);
            // A prepared mark may receive its first vertex buffers after layout.
            if (!entry || !this.#markAdapter.isEntryActive(entry)) {
                continue;
            }
            this.#entries.add(entry);

            const graphics = entry.graphics;
            const order = mark.getOrder?.();
            const drawableRequests = requests
                .map((request) => ({
                    ...request,
                    callback: graphics.render(
                        order
                            ? { ...request.options, orderPass: "all" }
                            : request.options
                    ),
                    orderCallbacks:
                        order && !this.globalOptions.picking
                            ? order.passes.map((orderPass, index) =>
                                  graphics.render({
                                      ...request.options,
                                      orderPass,
                                      secondOrderPass: index === 1,
                                  })
                              )
                            : undefined,
                }))
                .filter((request) => request.callback);
            if (drawableRequests.length == 0) {
                continue;
            }

            const placement = drawableRequests[0].placement;
            const prepareOptions = placement
                ? { ...this.globalOptions, placement }
                : this.globalOptions;
            const prepareOperations = graphics
                .prepareRender(prepareOptions)
                .map((op) => ifEnabled(op));

            this.#batch.push(() => {
                enabled =
                    this.#markAdapter.isEntryDrawable(entry) &&
                    (this.globalOptions.applyViewOpacity === false ||
                        mark.unitView.getEffectiveOpacity() > 0);
                viewportVisible = true;
                orderActive =
                    !!order && !this.globalOptions.picking && order.isActive();
            });
            // Change program, set common uniforms (mark properties, shared domains)
            this.#batch.push(...prepareOperations);

            /** @type {BufferedRenderingRequest | undefined} */
            let previous;
            for (const request of drawableRequests) {
                const coords = request.coords;
                // Render each facet
                if (
                    !previous ||
                    request.options.skipPixelOffset !==
                        previous.options.skipPixelOffset ||
                    request.options.rotationFrame !==
                        previous.options.rotationFrame ||
                    !coords.sharesPresentation(previous.coords) ||
                    !clipOptionsEqual(request.clip, previous.clip) ||
                    !clipOptionsEqual(request.cullClip, previous.cullClip)
                ) {
                    this.#batch.push(
                        ifEnabled(() => {
                            // Suppress rendering if viewport is outside the clip.
                            viewportVisible = graphics.setViewport(
                                this.#canvasSize,
                                this.#dpr,
                                coords,
                                request.clip,
                                request.cullClip,
                                request.options.skipPixelOffset
                                    ? 0
                                    : this.#pixelOffset,
                                this.#framebufferInfo,
                                request.options.rotationFrame
                            );
                        })
                    );
                }
                const { callback, orderCallbacks } = request;
                const draw = orderCallbacks
                    ? () => {
                          if (orderActive) {
                              for (const drawPass of orderCallbacks) {
                                  drawPass();
                              }
                          } else {
                              callback();
                          }
                      }
                    : callback;
                this.#batch.push(ifEnabledAndVisible(draw));
                previous = request;
            }
        }
    }
}
