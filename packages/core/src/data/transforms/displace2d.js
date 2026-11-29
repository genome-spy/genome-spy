import { BEHAVIOR_COLLECTS, BEHAVIOR_MODIFIES } from "../flowNode.js";
import {
    activateExprRefProps,
    isExprRef,
} from "../../paramRuntime/paramUtils.js";
import Transform from "./transform.js";
import { getResolvedTriangleDirection } from "../../view/triangleProjection.js";
import {
    advanceDisplace2DFrame,
    DEFAULT_ANIMATION_HALF_LIFE,
    displace2DFrameInterval,
    prepareDisplace2DItem,
    prepareDisplace2DSolver,
} from "../columnar/kernels/displace2dMotion.js";
import {
    createDisplace2DViewport,
    validateAnimationHalfLife,
    validateDisplace2DKey,
} from "../columnar/kernels/displace2dGeometry.js";

/**
 * @typedef {object} PlacementProps
 * @prop {number | import("../../spec/channel.js").Field} width
 * @prop {number | import("../../spec/channel.js").Field} height
 * @prop {number | import("../../spec/channel.js").Field} anchorWidth
 * @prop {number | import("../../spec/channel.js").Field} anchorHeight
 */

/**
 * @typedef {import("./displace2dConstraintSolver.js").ConstraintItem & {
 *     displayX: number,
 *     displayY: number
 * }} PlacementItem
 */

/** @typedef {(datum: import("../flowNode.js").Datum) => number} DimensionAccessor */

/** @typedef {Map<any, PlacementItem | undefined> | WeakMap<any, PlacementItem | undefined>} PlacementStateMap */

/**
 * Computes non-overlapping placements for a two-dimensional batch.
 */
export default class Displace2DTransform extends Transform {
    #placementBootstrapped = false;

    /** @type {import("../../scales/scaleResolution.js").default} */
    #xScaleResolution;

    /** @type {import("../../scales/scaleResolution.js").default} */
    #yScaleResolution;

    /** @type {boolean} */
    #triangle;

    /** @type {import("../flowNode.js").Datum[]} */
    #data = [];

    // TODO: A shared buffered-transform helper could own datum and batch-marker
    // capture/replay. TransitionTransform currently implements the same pattern.
    /** @type {{ index: number, flowBatch: import("../../types/flowBatch.js").FlowBatch }[]} */
    #batchStarts = [];

    /** @type {import("../flowNode.js").Datum[]} */
    #liveData = [];

    /** @type {{ index: number, flowBatch: import("../../types/flowBatch.js").FlowBatch }[]} */
    #liveBatchStarts = [];

    /** @type {import("./displace2dConstraintSolver.js").Displace2DConstraintSolver<PlacementItem>[]} */
    #relaxations = [];

    /** @type {PlacementStateMap} */
    #states;

    #animationRequested = false;

    /** @type {number | undefined} */
    #lastAnimationTimestamp;

    /** @type {import("../../utils/animator.js").default | undefined} */
    #animator;

    /** @type {[string, string]} */
    #as;

    /** @type {ReturnType<Transform["createFieldAccessor"]>} */
    #xAccessor;

    /** @type {ReturnType<Transform["createFieldAccessor"]>} */
    #yAccessor;

    /** @type {ReturnType<Transform["createFieldAccessor"]> | undefined} */
    #keyAccessor;

    /** @type {DimensionAccessor} */
    #widthAccessor;

    /** @type {DimensionAccessor} */
    #heightAccessor;

    /** @type {DimensionAccessor} */
    #anchorWidthAccessor;

    /** @type {DimensionAccessor} */
    #anchorHeightAccessor;

    /** @type {() => number} */
    #animationHalfLifeReader = () => DEFAULT_ANIMATION_HALF_LIFE;

    get behavior() {
        return BEHAVIOR_COLLECTS | BEHAVIOR_MODIFIES;
    }

    /**
     * @param {import("../../spec/transform.js").Displace2DParams} params
     * @param {import("../flowNode.js").ParamRuntimeProvider} paramRuntimeProvider
     */
    constructor(params, paramRuntimeProvider) {
        super(params, paramRuntimeProvider);

        this.#animator = paramRuntimeProvider?.context?.animator;

        this.#as = params.as ?? ["xDisplacement", "yDisplacement"];
        if (params.key && this.#as.includes(params.key)) {
            throw new Error("displace2d output fields must preserve the key.");
        }

        this.#xAccessor = this.createFieldAccessor(params, "x");
        this.#yAccessor = this.createFieldAccessor(params, "y");
        this.#keyAccessor = params.key
            ? this.createFieldAccessor(params, "key")
            : undefined;
        this.#states = params.key ? new Map() : new WeakMap();

        const placementProps = {
            width: params.width,
            height: params.height,
            anchorWidth: params.anchorWidth ?? 0,
            anchorHeight: params.anchorHeight ?? 0,
        };
        const hasReactiveProps = Object.values(placementProps).some(isExprRef);

        const placementChanged = () => {
            if (this.#placementBootstrapped && this.completed) {
                this.#scheduleReplay();
            }
        };

        const props = hasReactiveProps
            ? /** @type {any} */ (
                  activateExprRefProps(
                      this.paramRuntime,
                      placementProps,
                      placementChanged,
                      (disposer) => this.registerDisposer(disposer)
                  )
              )
            : /** @type {any} */ (placementProps);

        /** @param {keyof PlacementProps} property @param {() => number} getValue */
        const dimensionAccessor = (property, getValue) => {
            const param = params[property];
            return typeof param == "string"
                ? this.createFieldAccessor(params, property)
                : getValue;
        };

        this.#widthAccessor = dimensionAccessor("width", () => props.width);
        this.#heightAccessor = dimensionAccessor("height", () => props.height);
        this.#anchorWidthAccessor = dimensionAccessor(
            "anchorWidth",
            () => props.anchorWidth
        );
        this.#anchorHeightAccessor = dimensionAccessor(
            "anchorHeight",
            () => props.anchorHeight
        );

        const animationHalfLife =
            params.animationHalfLife ?? DEFAULT_ANIMATION_HALF_LIFE;
        if (!isExprRef(animationHalfLife)) {
            validateAnimationHalfLife(animationHalfLife);
        }
        this.#animationHalfLifeReader = this.watchExprRef(
            animationHalfLife,
            () => validateAnimationHalfLife(this.#animationHalfLifeReader())
        );

        const view = /** @type {import("../../view/view.js").default} */ (
            paramRuntimeProvider
        );
        this.#xScaleResolution = view.getScaleResolution("x");
        this.#yScaleResolution = view.getScaleResolution("y");
        if (!this.#xScaleResolution || !this.#yScaleResolution) {
            throw new Error("displace2d requires x and y scales.");
        }
        this.#triangle = getResolvedTriangleDirection(view) !== undefined;

        const scaleChanged = () => this.#scheduleReplay();
        for (const resolution of [
            this.#xScaleResolution,
            this.#yScaleResolution,
        ]) {
            this.registerDisposer(
                resolution.getMappingRef().subscribe(scaleChanged)
            );
        }
        this.registerDisposer(
            view._addBroadcastHandler("layoutComputed", () =>
                this.#scheduleReplay()
            )
        );

        this.registerDisposer(() => {
            this.#cancelReplay();
            this.#cancelAnimation();
        });
    }

    complete() {
        const bootstrap = !this.#placementBootstrapped;
        if (bootstrap || !this.#hasScaleLayout()) {
            // Establish data-driven scale domains before reading the scales,
            // or publish neutral offsets until layout is available.
            for (const datum of this.#data) {
                datum[this.#as[0]] = 0;
                datum[this.#as[1]] = 0;
            }
            this.#publishBufferedData();
            if (bootstrap) {
                this.#placementBootstrapped = true;
                this.#scheduleReplay();
            }
            return;
        }

        this.#placeFacets();
        this.#publishBufferedData();
        this.#requestAnimation();
    }

    /**
     * @param {number} start
     * @param {number} end
     * @param {PlacementStateMap} nextStates
     */
    #place(start, end, nextStates) {
        const data = this.#data;
        const keyAccessor = this.#keyAccessor;
        const xScale = this.#xScaleResolution.getScale();
        const yScale = this.#yScaleResolution.getScale();
        const xAxisLength = this.#xScaleResolution.getAxisLength();
        const yAxisLength = this.#yScaleResolution.getAxisLength();
        const geometry = createDisplace2DViewport({
            xScale,
            yScale,
            xAxisLength,
            yAxisLength,
            triangle: this.#triangle,
        });
        /** @type {PlacementItem[]} */
        const items = [];
        const progressive =
            this.#animator && this.#animator.transitionsEnabled !== false;
        let initialized = false;
        let retained = false;

        for (let dataIndex = start; dataIndex < end; dataIndex++) {
            const datum = data[dataIndex];
            const key = keyAccessor ? keyAccessor(datum) : datum;
            if (keyAccessor) {
                validateDisplace2DKey(key);
                if (nextStates.has(key)) {
                    throw new Error(`displace2d key must be unique: ${key}`);
                }
            }
            let item = progressive ? this.#states.get(key) : undefined;
            if (keyAccessor) {
                nextStates.set(key, item);
            }
            const x = this.#xAccessor(datum);
            const y = this.#yAccessor(datum);
            const anchorX = geometry.x(x, y);
            const anchorY = geometry.y(x, y);

            // An off-viewport anchor would pull its label back into view.
            if (!geometry.contains(anchorX, anchorY)) {
                datum[this.#as[0]] = 0;
                datum[this.#as[1]] = 0;
                continue;
            }

            if (item) retained = true;
            else initialized = true;
            item = prepareDisplace2DItem(
                {
                    datum,
                    anchorX,
                    anchorY,
                    width: this.#widthAccessor(datum),
                    height: this.#heightAccessor(datum),
                    anchorWidth: this.#anchorWidthAccessor(datum),
                    anchorHeight: this.#anchorHeightAccessor(datum),
                    priority: items.length,
                },
                item
            );
            if (progressive) {
                nextStates.set(key, item);
            }
            items.push(item);
        }
        if (items.length == 0) {
            return undefined;
        }

        const solver = prepareDisplace2DSolver(
            items,
            xAxisLength,
            yAxisLength,
            progressive,
            retained,
            initialized
        );
        for (const item of items) {
            item.datum[this.#as[0]] =
                (progressive ? item.displayX : item.x) - item.anchorX;
            item.datum[this.#as[1]] =
                (progressive ? item.displayY : item.y) - item.anchorY;
        }

        return progressive ? solver : undefined;
    }

    #placeFacets() {
        this.#relaxations = [];
        const nextStates = this.#keyAccessor ? new Map() : this.#states;
        const boundaries = this.#batchStarts;
        let start = 0;
        // Only facets split collision groups. The final iteration closes the
        // last group at the end of the buffer.
        for (let i = 0; i <= boundaries.length; i++) {
            const boundary = boundaries[i];
            if (boundary && boundary.flowBatch.type !== "facet") {
                continue;
            }
            const end = boundary?.index ?? this.#data.length;
            if (start < end) {
                const relaxation = this.#place(start, end, nextStates);
                if (relaxation) {
                    this.#relaxations.push(relaxation);
                }
            }
            start = end;
        }
        this.#states = nextStates;
    }

    /**
     * @param {import("../flowNode.js").Datum[]} data
     * @param {{ index: number, flowBatch: import("../../types/flowBatch.js").FlowBatch }[]} batchStarts
     */
    #propagateData(data, batchStarts) {
        let start = 0;
        for (const { index, flowBatch } of batchStarts) {
            while (start < index) {
                this._propagate(data[start++]);
            }
            super.beginBatch(flowBatch);
        }
        while (start < data.length) {
            this._propagate(data[start++]);
        }
    }

    #publishBufferedData() {
        this.#propagateData(this.#data, this.#batchStarts);
        super.complete();
        // Completion can synchronously notify downstream observers. Transfer
        // the staging buffers only after those callbacks return.
        this.#liveData = this.#data;
        this.#liveBatchStarts = this.#batchStarts;
        this.#data = [];
        this.#batchStarts = [];
    }

    #requestAnimation() {
        if (this.#relaxations.length == 0) {
            this.#lastAnimationTimestamp = undefined;
            return;
        }

        if (
            !this.#animator ||
            this.#animator.transitionsEnabled === false ||
            this.#animationRequested
        ) {
            return;
        }

        this.#animationRequested = true;
        this.#animator.requestTransition(this.#animate);
    }

    #cancelAnimation() {
        this.#animator?.cancelTransition(this.#animate);
        this.#animationRequested = false;
    }

    /** @param {number} timestamp */
    #animate = (timestamp) => {
        this.#animationRequested = false;
        if (this.disposed) {
            return;
        }

        const elapsed = displace2DFrameInterval(
            timestamp,
            this.#lastAnimationTimestamp
        );
        this.#lastAnimationTimestamp = timestamp;
        const { changed, pending } = advanceDisplace2DFrame(
            this.#relaxations,
            elapsed,
            this.#animationHalfLifeReader()
        );
        if (changed) {
            this.#writeRelaxedOffsets();
            this.#replayChildren();
        }
        if (pending) {
            this.#requestAnimation();
        } else {
            this.#lastAnimationTimestamp = undefined;
        }
    };

    #writeRelaxedOffsets() {
        for (const relaxation of this.#relaxations) {
            for (const item of relaxation.items) {
                const placement = /** @type {PlacementItem} */ (item);
                item.datum[this.#as[0]] = placement.displayX - item.anchorX;
                item.datum[this.#as[1]] = placement.displayY - item.anchorY;
            }
        }
    }

    #replayChildren() {
        for (const child of this.children) {
            child.reset();
        }
        this.#propagateData(this.#liveData, this.#liveBatchStarts);
        for (const child of this.children) {
            child.complete();
        }
    }

    /** @param {import("../../types/flowBatch.js").FlowBatch} flowBatch */
    beginBatch(flowBatch) {
        this.#batchStarts.push({ index: this.#data.length, flowBatch });
    }

    #hasScaleLayout() {
        return (
            this.#xScaleResolution.getAxisLength() > 0 &&
            this.#yScaleResolution.getAxisLength() > 0
        );
    }

    #runScheduledReplay = () => {
        if (this.#isReplayReady()) {
            this.requestRepropagate();
        }
    };

    #isReplayReady() {
        return (
            this.#placementBootstrapped &&
            !this.disposed &&
            this.completed &&
            this.#hasScaleLayout()
        );
    }

    #scheduleReplay() {
        this.#cancelReplay();
        if (!this.#isReplayReady()) {
            return;
        }

        this.paramRuntime.requestUpdate(this.#runScheduledReplay);
    }

    #cancelReplay() {
        this.paramRuntimeProvider?.paramRuntime?.cancelUpdate(
            this.#runScheduledReplay
        );
    }

    reset() {
        // Preserve frame timing across replays while labels are still moving.
        this.#cancelAnimation();
        super.reset();
        this.#data.length = 0;
        this.#batchStarts.length = 0;
    }

    /**
     * @param {import("../flowNode.js").Datum} datum
     */
    handle(datum) {
        this.#data.push(datum);
    }
}
