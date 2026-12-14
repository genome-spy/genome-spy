import { isDiscrete } from "vega-scale";
import { getDefaultScaleType } from "../scales/scaleRules.js";
import { analyzeExpression } from "../utils/expression.js";
import { annotateSpecError } from "../utils/specError.js";
import { getSpecLocation } from "../utils/specOrigin.js";
import { getResolvedTriangleDirection } from "./triangleProjection.js";

/** @typedef {Record<string, any>} Declaration */

/** @param {Declaration} source */
function transposeChannel(source) {
    source.channel = source.channel === "y" ? "x" : "y";
}

const sides = new Map([
    ["top", "left"],
    ["left", "bottom"],
    ["bottom", "right"],
    ["right", "top"],
]);

/** @param {Declaration} object @param {string} a @param {string} b */
function swap(object, a, b) {
    if (!object) return;
    const present = a in object;
    const value = object[a];
    if (b in object) object[a] = object[b];
    else delete object[a];
    if (present) object[b] = value;
    else delete object[b];
}

/** @param {Declaration} object @param {string} key @param {number} origin */
function reflect(object, key, origin) {
    const value = object[key];
    if (typeof value === "number") object[key] = origin - value;
    else value.expr = `${origin} - (${value.expr})`;
}

/**
 * Rotate the private import instance before inheritance and scale resolution.
 * Normalized y points up, whereas pixel offsets point down.
 * @param {import("../spec/view.js").ViewSpec} spec
 * @param {import("./view.js").default} parent
 */
export function transposeTrack(spec, parent) {
    /** @param {Declaration} source @param {string} key @param {string} reason @returns {never} */
    function reject(source, key, reason) {
        throw annotateSpecError(
            new Error(`Cannot transpose ${key}: ${reason}`),
            getSpecLocation(source, parent.context.getSpecOrigin, [key])
        );
    }

    if (getResolvedTriangleDirection(parent)) {
        reject(spec, "projection", "inherited triangle projection");
    }

    /** @param {Declaration} object @param {string} key */
    function checkExpression(object, key) {
        const { globals, usesScaleHelper } = analyzeExpression(
            object[key],
            getSpecLocation(object, parent.context.getSpecOrigin, [key])
        );
        if (
            usesScaleHelper ||
            globals.includes("width") ||
            globals.includes("height")
        ) {
            reject(object, key, object[key]);
        }
    }

    /** @param {Declaration} object */
    function checkExpressions(object) {
        if (!object || typeof object !== "object") return;
        for (const [key, value] of Object.entries(object)) {
            // Inline rows, field mappings and handler options can contain arbitrary keys.
            if (key === "fields" || key === "tooltip") continue;
            if (key === "values" && !object.unitsPerPixel) continue;
            if (
                (key === "expr" || key === "test") &&
                typeof value === "string"
            ) {
                checkExpression(object, key);
            } else {
                checkExpressions(value);
            }
        }
    }

    /**
     * A shared scale can be declared above or below the first field using it.
     * Choose one owner after visiting the whole resolution group.
     * @typedef {{scale?: Declaration, field?: Declaration}} Group
     */

    /** @param {Group} group */
    function invert(group) {
        const { field, scale } = group;
        if (!field && !scale) return;
        const owner = scale ?? (field.scale ??= {});
        if (
            parent.getConfiguredOrDefaultResolution("x", "scale") !==
            "independent"
        ) {
            reject(
                spec,
                "y",
                "the resulting x scale must be local to the track"
            );
        }
        if (owner.range || typeof owner.reverse === "object") {
            reject(
                owner,
                owner.range ? "range" : "reverse",
                "custom ranges and dynamic reversal are unsupported"
            );
        }
        // Discrete y scales default to reversed, while discrete x scales do not.
        const reverse =
            owner.reverse ??
            (isDiscrete(owner.type ?? getDefaultScaleType("y", field?.type)) ||
                (parent.options.surroundSide === "right" &&
                    field?.type === "quantitative"));
        owner.reverse = !reverse;
    }

    /** @param {Declaration} view */
    function transposeDependencies(view) {
        for (const key of [
            "projection",
            "aspectRatio",
            "import",
            "multiscale",
            "facet",
            "surround",
            "concat",
            "hconcat",
            "vconcat",
        ]) {
            if (key in view)
                reject(view, key, "expected a Cartesian unit or layer");
        }
        for (const param of view.params ?? []) {
            for (const key of ["select", "ruler", "bind"]) {
                if (param[key])
                    reject(
                        param,
                        key,
                        "declare controllers at the import site"
                    );
            }
            if (param.expr) checkExpression(param, "expr");
        }
        for (const key of [
            "encoding",
            "mark",
            "transform",
            "opacity",
            "axes",
            "scales",
            "width",
            "height",
            "visible",
            "title",
            "view",
            "viewportHeight",
            "viewportWidth",
        ]) {
            checkExpressions(view[key]);
        }
        checkExpressions(view.data?.url);
        const lazy = view.data?.lazy;
        if (lazy) {
            if (
                ![
                    "axisGenome",
                    "bigwig",
                    "figwig",
                    "bigbed",
                    "indexedFasta",
                    "bam",
                    "tabix",
                    "gff3",
                    "vcf",
                ].includes(lazy.type)
            ) {
                reject(lazy, "type", lazy.type);
            }
            checkExpressions(lazy);
            transposeChannel(lazy);
        }
        for (const transform of view.transform ?? []) {
            if (
                ["linearizeGenomicCoordinate", "filterScoredLabels"].includes(
                    transform.type
                )
            ) {
                transposeChannel(transform);
            } else if (transform.type === "lookup" && transform.from.lazy) {
                transposeChannel(transform.from.lazy);
            } else if (
                transform.channel ||
                ["coordinateLookup", "displace2d", "branch", "cross"].includes(
                    transform.type
                )
            ) {
                reject(transform, "type", transform.type);
            }
        }
        if (view.opacity?.unitsPerPixel && view.opacity.channel !== "auto") {
            transposeChannel(view.opacity);
        }
    }

    /** @param {Declaration} view @param {Declaration} encoding @param {Group} group */
    function collectScale(view, encoding, group) {
        const y = encoding.y;
        if (y && !("value" in y) && y.scale !== null) group.field ??= y;
        const scale = view.scales?.y ?? y?.scale;
        if (scale) {
            if (group.scale && "reverse" in group.scale && "reverse" in scale) {
                if (group.scale.reverse !== scale.reverse)
                    reject(
                        scale,
                        "reverse",
                        "inconsistent shared scale direction"
                    );
                delete scale.reverse;
            }
            if (!group.scale || "reverse" in scale || view.scales?.y)
                group.scale = scale;
        }
        const resolution = view.resolve?.scale;
        if ((resolution?.y ?? resolution?.default) === "forced") {
            reject(
                view,
                "resolve",
                "forced sharing may change the parent's scale"
            );
        }
    }

    /** @param {Declaration} view @param {Declaration} encoding */
    function transposePositions(view, encoding) {
        swap(view, "width", "height");
        swap(view, "viewportWidth", "viewportHeight");
        for (const map of [
            view.scales,
            view.resolve?.scale,
            view.resolve?.axis,
        ]) {
            if (map?.xOffset || map?.yOffset)
                reject(view, "xOffset", "offset scales");
            swap(map, "x", "y");
            swap(map, "x2", "y2");
        }
        if (encoding.dx || encoding.dy)
            reject(view, "encoding", "use direct pixel offsets");
        swap(view.axes, "x", "y");
        swap(encoding, "x", "y");
        swap(encoding, "x2", "y2");
        for (const axis of [
            view.axes?.x,
            view.axes?.y,
            encoding.x?.axis,
            encoding.y?.axis,
        ]) {
            if (axis?.orient) axis.orient = sides.get(axis.orient);
        }

        if (encoding.angle)
            reject(encoding, "angle", "use a constant mark angle");
        for (const key of ["x", "x2"]) {
            const position = encoding[key];
            if (position && "value" in position) reflect(position, "value", 1);
            else if (position?.scale === null) {
                if ("expr" in position) reflect(encoding, key, 1);
                else if (typeof position.datum === "number")
                    reflect(position, "datum", 1);
                else reject(encoding, key, "unscaled field position");
            }
        }
    }

    /** @param {Declaration} view @param {Declaration} encoding @param {Declaration} effective */
    function transposeMark(view, encoding, effective) {
        const mark =
            typeof view.mark === "string" ? { type: view.mark } : view.mark;
        for (const suffix of ["Offset", "2Offset"]) {
            const x = "x" + suffix;
            const y = "y" + suffix;
            for (const key of [x, y]) {
                const offset = encoding[key];
                if (
                    offset &&
                    (offset.condition ||
                        !(
                            "value" in offset ||
                            (offset.scale === null && "expr" in offset)
                        ))
                ) {
                    reject(encoding, key, "expected a direct pixel offset");
                }
            }
            swap(encoding, x, y);
            if (encoding[y]) {
                if ("value" in encoding[y]) reflect(encoding[y], "value", 0);
                else reflect(encoding, y, 0);
            }
            swap(mark, x, y);
            if (mark?.[y] != null) reflect(mark, y, 0);
        }

        if (!mark) return;
        if (!["rect", "rule", "point", "text"].includes(mark.type))
            reject(view, "mark", mark.type);
        if (
            mark.type === "rule" &&
            (effective.x || mark.x != null) &&
            (effective.y || mark.y != null) &&
            !effective.x2 &&
            !effective.y2 &&
            mark.x2 == null &&
            mark.y2 == null
        ) {
            reject(view, "mark", "specify a rule endpoint explicitly");
        }
        for (const key of [
            "dx",
            "dy",
            "shadowOffsetX",
            "shadowOffsetY",
            "fillGradientStrength",
            "hatch",
        ]) {
            if (key in mark) reject(mark, key, "directional style");
        }
        for (const key in mark) {
            if (
                key.startsWith("viewportEdgeFade") ||
                (key.startsWith("cornerRadius") && key !== "cornerRadius")
            )
                reject(mark, key, "directional style");
        }
        view.mark = mark;
        swap(mark, "minWidth", "minHeight");
        swap(mark, "paddingX", "paddingY");
        swap(mark, "x", "y");
        swap(mark, "x2", "y2");
        for (const key of ["x", "x2"]) {
            if (key in mark) reflect(mark, key, 1);
        }
        for (const key of ["clamp", "clip", "cullByVisibleRange"]) {
            if (mark[key] === "x" || mark[key] === "y")
                mark[key] = mark[key] === "x" ? "y" : "x";
        }
        if (mark.type === "point" || mark.type === "text") {
            if (typeof mark.angle === "object")
                reject(mark, "angle", "expected a constant angle");
            mark.angle = (mark.angle ?? 0) - 90;
        }
    }

    /** @param {Declaration} view @param {Declaration} inherited @param {Group} group */
    function visit(view, inherited, group) {
        transposeDependencies(view);
        const encoding = view.encoding ?? {};
        const effective = { ...inherited, ...encoding };
        collectScale(view, encoding, group);
        transposePositions(view, encoding);
        transposeMark(view, encoding, effective);
        if (view.layer) {
            const resolution = view.resolve?.scale;
            for (const child of view.layer) {
                const policy = child.resolve?.scale;
                if (
                    (resolution?.x ?? resolution?.default) === "independent" ||
                    (policy?.y ?? policy?.default) === "excluded" ||
                    child.scales?.y
                ) {
                    const local = {};
                    visit(child, effective, local);
                    invert(local);
                } else visit(child, effective, group);
            }
        } else if (!view.mark)
            reject(view, "mark", "expected a Cartesian unit or layer");
    }
    const group = {};
    visit(spec, {}, group);
    invert(group);
}
