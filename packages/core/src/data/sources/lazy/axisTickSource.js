/** @import { Scalar } from "../../../spec/channel.js" */
/** @import { ScaleType } from "../../../spec/scale.js" */
import { isScaleLocus } from "../../../genome/scaleLocus.js";
import { shallowArrayEquals } from "../../../utils/arrayUtils.js";
import { isExprRef } from "../../../paramRuntime/exprRef.js";
import { isContinuous } from "vega-scale";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import { isInChromeSubtree } from "../../../view/viewChrome.js";
import {
    isIndexLikeDomainType,
    toExternalIndexLikeInterval,
} from "../../../scales/indexLikeDomainUtils.js";
import {
    validTicks,
    tickValues,
    tickFormat,
    tickCount,
} from "../../../scale/ticks.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import SingleAxisLazySource from "./singleAxisLazySource.js";

/** Publish ordered tick positions for an axis and its grid. */
export default class AxisTickSource extends SingleAxisLazySource {
    /** @type {Scalar[]} */
    ticks = [];

    /** @type {string[]} */
    tickLabels = [];

    /** @type {number[]} */
    #minorTicks = [];

    /** @type {number[]} */
    zoomExtentTicks = [];

    /**
     * @type {import("../../../paramRuntime/types.js").ExprRefFunction | undefined}
     */
    #tickCountExpression;

    /**
     * @type {((axisLength: number) => void) | undefined}
     */
    #setAxisLength;

    /**
     * @param {import("../../../spec/data.js").AxisTicksData} params
     * @param {import("../../../view/view.js").default} view
     */
    constructor(params, view) {
        /** @type {import("../../../spec/data.js").AxisTicksData} params */
        const paramsWithDefaults = {
            axis: {},
            ...params,
        };

        super(view, paramsWithDefaults.channel);

        this.params = paramsWithDefaults;
        const scaleType = this.scaleResolution.getResolvedScaleType();
        if (scaleType !== "band" && scaleType !== "point")
            this.registerDisposer(
                this.scaleResolution.subscribeZoomExtent(() => {
                    // Before the first load, initialization will generate the ticks.
                    if (this.completed) {
                        void this.onDomainChanged();
                    }
                })
            );

        const tickCountSpec = paramsWithDefaults.axis.tickCount;
        if (isExprRef(tickCountSpec)) {
            const paramRuntime = new ViewParamRuntime(
                () => view.paramRuntime,
                (channel) => view.getScaleResolution(channel),
                undefined,
                { getSpecOrigin: view.context.getSpecOrigin }
            );
            this.#setAxisLength = paramRuntime.allocateSetter(
                "axisLength",
                0,
                true
            );
            this.#tickCountExpression = paramRuntime.watchExpression(
                tickCountSpec,
                () => {
                    void this.onDomainChanged();
                },
                {
                    scopeOwned: false,
                    registerDisposer: (disposer) =>
                        this.registerDisposer(disposer),
                }
            );
            this.registerDisposer(() => paramRuntime.dispose());
        }
    }

    // Paired guides receive the same resolved axis object. Authored sources
    // can reuse a declaration across unrelated scales and parameter scopes.
    get shareKey() {
        return isInChromeSubtree(this.view) ? this.params.axis : undefined;
    }

    get label() {
        return "axisTickSource";
    }

    async load() {
        // Force the ticks to be recalculated. This is needed because the async
        // initialization process and non-deterministic order of events.
        this.ticks = null;
        await this.onDomainChanged();
    }

    async onDomainChanged() {
        const scale = this.scaleResolution.getScale();
        const type = /** @type {ScaleType} */ (scale.type);
        const axisLength = this.scaleResolution.getAxisLength();
        const axisParams = this.params.axis;
        this.#setAxisLength?.(axisLength);

        const requestedCount = this.#tickCountExpression
            ? this.#tickCountExpression()
            : axisParams.tickCount;

        const count = tickCount(scale, requestedCount, axisParams.tickMinStep);

        const endpointMode = isContinuous(type)
            ? axisParams.tickEndpoints
            : false;
        const subdivide =
            (axisParams.minorTicks || axisParams.minorGrid) &&
            isIndexLikeDomainType(type);
        /** @type {number[]} */
        const minorTicks = [];
        const generatedTicks = axisParams.values
            ? validTicks(scale, axisParams.values, count)
            : endpointMode === "only"
              ? []
              : tickValues(
                    scale,
                    count,
                    subdivide ? minorTicks : undefined,
                    axisParams.minorTickDivisions
                );

        let extraValues =
            endpointMode === "only" ? [] : (axisParams.extraValues ?? []);
        if (endpointMode) {
            const domain = scale.domain();
            // Add the existing limits; never round or expand the scale itself.
            extraValues = extraValues.concat(
                toExternalIndexLikeInterval(type, [
                    domain[0],
                    domain.at(-1),
                ]).filter(Number.isFinite)
            );
        }
        const extraTicks =
            !axisParams.values && extraValues.length && isContinuous(type)
                ? validTicks(scale, extraValues)
                : [];
        const ticks = extraTicks.length
            ? mergeExtraValues(generatedTicks, extraTicks)
            : generatedTicks;
        const zoomExtentTicks = this.scaleResolution.hasConfiguredZoomExtent()
            ? toExternalIndexLikeInterval(type, this.scaleResolution.zoomExtent)
            : [];
        const format = tickFormat(scale, requestedCount, axisParams.format);
        if (
            this.ticks &&
            shallowArrayEquals(ticks, this.ticks) &&
            shallowArrayEquals(minorTicks, this.#minorTicks) &&
            shallowArrayEquals(zoomExtentTicks, this.zoomExtentTicks) &&
            ticks.every((value, i) => format(value) === this.tickLabels[i])
        )
            return;

        this.ticks = ticks;
        this.tickLabels = ticks.map(format);
        this.#minorTicks = minorTicks;
        this.zoomExtentTicks = zoomExtentTicks;

        const explicit = new Set(axisParams.values ? ticks : extraTicks);
        const genome = isScaleLocus(scale) ? scale.genome() : undefined;

        /** @param {Scalar} value @param {string} label @param {boolean} major */
        const row = (value, label, major) => ({
            value,
            label,
            explicit: explicit.has(value),
            ...(subdivide ? { major } : {}),
            ...(typeof value === "number" && zoomExtentTicks.includes(value)
                ? { zoomExtent: true }
                : {}),
            ...(genome
                ? { chromLabel: genome.toChromosome(Number(value)).name }
                : {}),
        });
        const rows = ticks.map((value, i) =>
            row(value, this.tickLabels[i], true)
        );
        if (minorTicks.length) {
            // Fractional endpoints retain their labels but occupy whole bands.
            const occupied = new Set(extraTicks.map(Math.floor));
            for (const value of minorTicks) {
                if (!occupied.has(value)) rows.push(row(value, "", false));
            }
            rows.sort((a, b) => Number(a.value) - Number(b.value));
        }
        this.publishData([rows]);
    }
}

/**
 * @param {number[]} ticks
 * @param {number[]} extraValues
 * @returns {number[]}
 */
function mergeExtraValues(ticks, extraValues) {
    const merged = new Set(ticks);
    extraValues.forEach((value) => merged.add(value));
    return Array.from(merged).sort((a, b) => a - b);
}

registerBuiltInLazyDataSource("axisTicks", AxisTickSource);
