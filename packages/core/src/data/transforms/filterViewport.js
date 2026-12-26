import { coversDomain, quantizeWindow } from "../columnar/domainCoverage.js";
import { isExprRef, makeConstantExprRef } from "../../paramRuntime/exprRef.js";
import { collectConfiguredDomainExprRefs } from "../../scales/domainExpressions.js";
import { isIndexLikeDomainType } from "../../scales/indexLikeDomainUtils.js";
import { windowInput } from "../columnar/transforms/filterViewport.js";

/**
 * Keep the same parameter identity while the aligned window covers the viewport.
 * @param {import("../../spec/transform.js").FilterViewportParams} spec
 * @param {import("../../view/view.js").default} view
 */
export function createViewportWindowRef({ channel = "x", windowSize }, view) {
    const resolution = view.getScaleResolution(channel);
    if (!resolution || (channel !== "x" && channel !== "y"))
        throw new Error("filterViewport requires an x or y scale.");

    const { type, props } = resolution.getScale();
    if (!isIndexLikeDomainType(type))
        throw new Error("filterViewport requires an index or locus scale.");

    const fixed = resolution.domainSources.every(
        ({ domain }) =>
            Array.isArray(domain) &&
            !collectConfiguredDomainExprRefs(domain).length
    );
    if (
        !fixed ||
        (type === "index" && !resolution.isDomainDefinedExplicitly()) ||
        (typeof props.zoom === "object" && props.zoom.extent === "data")
    ) {
        throw new Error(
            "filterViewport requires an independent scale domain and zoom extent. Use a literal domain or the locus assembly extent."
        );
    }

    const runtime = view.paramRuntime;
    const domain = resolution.getDomainRef();
    const getSize = isExprRef(windowSize)
        ? runtime.createExpression(windowSize)
        : makeConstantExprRef(windowSize);
    /** @type {number[] | null} */
    let previous = null;
    let previousSize = 0;

    function updateWindow() {
        const size = getSize();
        if (!Number.isFinite(size) || size <= 0)
            throw new Error(
                "filterViewport windowSize must be finite and positive."
            );

        const interval = /** @type {number[]} */ (domain.get());
        const span = Math.abs(interval[1] - interval[0]);
        if (!span || span > size) {
            previous = null;
        } else if (
            !previous ||
            size !== previousSize ||
            !coversDomain(previous, interval)
        ) {
            previous = quantizeWindow(interval, size);
            previousSize = size;
        }
        return previous;
    }

    const dependencies = [domain, ...getSize.dependencies];
    return runtime.computed(windowInput, dependencies, updateWindow);
}
