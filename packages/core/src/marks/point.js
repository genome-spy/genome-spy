import { quantileSorted } from "d3-array";
import clamp from "../utils/clamp.js";
import Mark from "./mark.js";
import { getEncoderDataAccessor, isValueDef } from "../encoder/encoder.js";
import { isExprRef } from "../paramRuntime/paramUtils.js";
import { fixFill, fixStroke } from "./markUtils.js";
import { collectAppearanceSelections } from "../selection/selection.js";
import {
    collectSamplingSelections,
    compileSelectionPredicateTree,
} from "../selection/selectionPredicateTree.js";

/** @param {import("../spec/mark.js").StrokeAlign | boolean | undefined} value */
export function pointStrokeAlign(value) {
    return value === "outside"
        ? 2
        : value === "inside" || value === true
          ? 0
          : 1;
}

/** @extends {Mark<import("../spec/mark.js").PointProps>} */
export default class PointMark extends Mark {
    /** @type {(() => number) | undefined} */
    #semanticZoomFraction;

    /** @type {(() => number) | undefined} */
    #selectedSemanticZoomFraction;

    #semanticResourceRevision = 0;

    /** @type {((datum: import("../data/dataReadout.js").Datum) => boolean)[]} */
    #samplingSelections = [];

    initializeEncoders() {
        super.initializeEncoders();
        if (!this.#semanticZoomFraction) {
            const fraction = this.properties.semanticZoomFraction ?? 0;
            if (typeof fraction === "number" || isExprRef(fraction)) {
                this.#semanticZoomFraction = this.#bindFraction(fraction);
            } else {
                this.#semanticZoomFraction = this.#bindFraction(fraction.base);
                this.#selectedSemanticZoomFraction = this.#bindFraction(
                    fraction.selected
                );
            }
        }

        this.#samplingSelections = collectSamplingSelections(
            collectAppearanceSelections(this.encoders),
            this.hasSemanticSelectionFraction
        ).map((leaf) =>
            compileSelectionPredicateTree(leaf, (name) =>
                this.unitView.paramRuntime.findValue(name)
            )
        );
    }

    /** @param {import("../data/dataReadout.js").Datum} datum */
    isPreservedBySelection(datum) {
        return this.#samplingSelections.some((matches) => matches(datum));
    }

    get strokeAlignSource() {
        return this.properties.strokeAlign ?? this.properties.inwardStroke;
    }

    /** @param {import("../view/unitView.js").default} unitView */
    constructor(unitView) {
        super(unitView);

        if ("geometricZoomBound" in this.properties) {
            console.warn(
                'geometricZoomBound is deprecated. Use something like the following instead: "size": { "expr": "min(0.5 * pow(zoomLevel, 2), 200)" }.'
            );
        }
    }

    /** @param {number | import("../spec/parameter.js").ExprRef} fraction */
    #bindFraction(fraction) {
        return isExprRef(fraction)
            ? this.unitView.paramRuntime.watchExpression(fraction, () => {
                  this.#semanticResourceRevision++;
                  this.unitView.context.animator.requestRender();
              })
            : () => fraction;
    }

    /** @param {Parameters<Mark["getRenderingRevision"]>[0]} kind */
    getRenderingRevision(kind) {
        return (
            super.getRenderingRevision(kind) +
            (kind === "configuration" ? 0 : this.#semanticResourceRevision)
        );
    }

    get hasSemanticSelectionFraction() {
        return this.#selectedSemanticZoomFraction !== undefined;
    }

    /** @returns {import("../spec/channel.js").Channel[]} */
    getSupportedChannels() {
        return [
            ...super.getSupportedChannels(),
            "size",
            "semanticScore",
            "shape",
            "strokeWidth",
            "dx",
            "dy",
            "fill",
            "stroke",
            "fillOpacity",
            "strokeOpacity",
            "angle",
        ];
    }

    /**
     * @param {import("../spec/channel.js").Encoding} encoding
     * @returns {import("../spec/channel.js").Encoding}
     */
    fixEncoding(encoding) {
        const configured = this.unitView.getEncoding();
        const mark =
            typeof this.unitView.spec.mark == "object"
                ? this.unitView.spec.mark
                : {};
        const mayHaveLineShape =
            !isValueDef(encoding.shape) ||
            encoding.shape.value === "x" ||
            encoding.shape.value === "+";
        const configuredStrokeWidth = encoding.strokeWidth;

        for (const [legacy, offset] of /** @type {const} */ ([
            ["dx", "xOffset"],
            ["dy", "yOffset"],
        ])) {
            const legacyExplicit = configured[legacy] != null || legacy in mark;
            const offsetExplicit = configured[offset] != null || offset in mark;

            if (legacyExplicit && offsetExplicit) {
                throw new Error(
                    `Point marks cannot combine legacy ${legacy} with ${offset}. Use only ${offset}.`
                );
            }
        }

        fixStroke(encoding, this.properties.filled);
        fixFill(encoding, this.properties.filled);

        if (
            mayHaveLineShape &&
            isValueDef(encoding.stroke) &&
            encoding.stroke.value === null
        ) {
            encoding.strokeOpacity = { value: 0 };
            if (configuredStrokeWidth) {
                encoding.strokeWidth = configuredStrokeWidth;
            }
        }

        delete encoding.color;
        delete encoding.opacity;

        return encoding;
    }

    initializeData() {
        const semanticScoreAccessor = this.encoders.semanticScore
            ? getEncoderDataAccessor(
                  this.encoders.semanticScore
              )?.asNumberAccessor()
            : undefined;
        if (semanticScoreAccessor) {
            this.sampledSemanticScores = this.unitView
                .getDataReadout()
                .sampleNumericField(semanticScoreAccessor, 10000);
            this.sampledSemanticScores.sort((a, b) => a - b);
        }
    }

    /** @param {"base" | "selected"} [kind] */
    getSemanticVisibleFraction(kind = "base") {
        const selected = kind === "selected";
        const read = selected
            ? this.#selectedSemanticZoomFraction
            : this.#semanticZoomFraction;
        if (!read) return selected ? 1 : 0;
        const fraction = read() ?? 0;
        return selected && fraction >= 1
            ? 1
            : clamp(fraction * this.unitView.getZoomLevel());
    }

    /** @param {"base" | "selected"} [kind] */
    getSemanticThreshold(kind = "base") {
        if (kind === "selected" && !this.hasSemanticSelectionFraction)
            return -Infinity;
        if (!this.sampledSemanticScores?.length) return -1;

        const p = 1 - this.getSemanticVisibleFraction(kind);
        if (p <= 0) return -Infinity;
        if (p >= 1) return Infinity;
        const scores = /** @type {number[]} */ (
            /** @type {unknown} */ (this.sampledSemanticScores)
        );
        return quantileSorted(scores, p);
    }
}
