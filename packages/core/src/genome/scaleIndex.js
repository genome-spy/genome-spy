import minorTickStep from "./minorTickStep.js";
import {
    createBandMapping,
    normalizeBandInterval,
} from "../scales/bandMapping.js";
import { ticks as d3ticks, tickStep, extent } from "d3-array";
import { format as d3format } from "d3-format";
import { bandSpace } from "vega-scale";
import { installBandScaleProperties } from "../scales/bandScaleProperties.js";
import { gapRank, installGroupingGapProperties } from "./indexGapMapping.js";

/**
 * Creates a "index" scale, which works similarly to d3's band scale but the domain
 * consists of integer indexes.
 */
export default function scaleIndex() {
    let domain = [0, 1];
    let range = [0, 1];

    let domainSpan = 1;

    /** @type {readonly number[] | undefined} */
    let gapDomain;

    /** @type {Map<number, ReturnType<typeof createBandMapping>>} */
    const gapMappings = new Map();

    /** @param {number} [extent] */
    const getMapping = (extent) => {
        const enabled = gaps.enabled();
        extent = enabled ? (extent ?? gaps.axisLength()) : 0;
        let mapping = gapMappings.get(extent);
        if (!mapping) {
            mapping = createBandMapping({
                domain,
                range,
                cuts: enabled ? gaps.positions : [],
                width: extent > 0 ? gaps.width / extent : 0,
                ranks: gapDomain,
                ...padding,
            });
            gapMappings.set(extent, mapping);
        }
        return mapping;
    };

    /** The offset added when formatting tick labels. */
    let numberingOffset = 0;

    const getStep = () => getMapping().step;
    const scaleFunction = (/** @type {number} */ x) => getMapping().position(x);

    /**
     * Returns band starts, like a band scale. Encoders apply within-band
     * placement. Index inputs are floored, while the domain and inversion
     * remain continuous for zooming and panning.
     *
     * @type {import("./scaleIndex.js").ScaleIndex}
     */
    const scale = /** @type {any} */ (scaleFunction);
    const invalidate = () => gapMappings.clear();
    const gaps = installGroupingGapProperties(scale, invalidate);
    const padding = installBandScaleProperties(scale, "index", invalidate);

    scale.invert = (y) => getMapping().invertPoint(y).value;
    scale.navigationMapping = getMapping;
    scale.gapMapping = (extent) =>
        gaps.enabled() && (extent ?? gaps.axisLength()) > 0
            ? getMapping(extent)
            : undefined;

    scale.sizeForStep = (step) => {
        if (!gaps.enabled())
            return (
                step *
                bandSpace(
                    domainSpan,
                    padding.paddingInner,
                    padding.paddingOuter
                )
            );
        if (!domainSpan && !gapDomain) return 0;
        const first = gapDomain?.[0] ?? gapRank(gaps.positions, domain[0]);
        const last = gapDomain?.[1] ?? gapRank(gaps.positions, domain[1], true);
        return (
            step *
                Math.max(
                    gapDomain ? Number.EPSILON : 1,
                    domainSpan - padding.paddingInner + 2 * padding.paddingOuter
                ) +
            gaps.width * (last - first)
        );
    };

    scale.gapDomain = () => gapDomain;

    // @ts-expect-error
    scale.domain = function (_, ranks) {
        if (arguments.length) {
            gapMappings.clear();
            gapDomain = ranks;
            // Exact gap edges may span less than one data band.
            const interval = extent(_);
            domain = ranks ? interval : normalizeBandInterval(interval);
            domainSpan = domain[1] - domain[0];

            return scale;
        } else {
            return domain.slice();
        }
    };

    // @ts-expect-error
    scale.range = function (_) {
        if (arguments.length) {
            gapMappings.clear();
            range = [..._];
            return scale;
        } else {
            return range;
        }
    };

    // @ts-expect-error
    scale.numberingOffset = function (_) {
        if (arguments.length) {
            numberingOffset = _;
            return scale;
        } else {
            return numberingOffset;
        }
    };

    scale.step = getStep;

    scale.bandwidth = () => Math.abs(getStep() * (1 - padding.paddingInner));

    scale.ticks = (count, minorTicks, divisions) => {
        // Axis ticks are placed at band centers, independently of alignment.
        const offset = numberingOffset - (1 - padding.paddingInner) / 2;
        const start = scale.invert(range[0]) + offset;
        const stop = scale.invert(range[1]) + offset;
        const requested = Math.min(count, Math.ceil(domainSpan));

        if (minorTicks) {
            const step = tickStep(start, stop, requested);
            if (Number.isFinite(step) && step > 1) {
                const minor = minorTickStep(step, divisions);
                for (
                    let x = Math.ceil(start / minor) * minor;
                    x <= stop;
                    x += minor
                ) {
                    if (x % step) minorTicks.push(x - numberingOffset);
                }
            }
        }

        return d3ticks(start, stop, requested)
            .filter(Number.isInteger)
            .map((x) => x - numberingOffset);
    };

    scale.tickFormat = (count, specifier) => {
        if (specifier) {
            throw new Error(
                "Index scale's tickFormat does not support a specifier!"
            );
        }

        const step = tickStep(
            domain[0],
            domain[1],
            Math.min(count, Math.ceil(domainSpan))
        );
        // Use higher display precision for smaller spans
        // TODO: max absolute value should be taken into account too. 2.00M vs 200M
        const numberFormat = step < 100000 ? d3format(",") : d3format(".3s");

        return /** @param {number} x */ (x) =>
            numberFormat(x + numberingOffset);
    };

    scale.copy = () => {
        const copy = scaleIndex()
            .domain(domain, gapDomain)
            .range(range)
            .paddingInner(padding.paddingInner)
            .paddingOuter(padding.paddingOuter)
            .align(padding.align)
            .numberingOffset(numberingOffset)
            .gapPositions(gaps.positions)
            .gapWidth(gaps.width)
            .axisLength(gaps.axisLength);
        if (scale.props) Object.assign(copy, { props: scale.props });
        return copy;
    };

    return scale;
}
