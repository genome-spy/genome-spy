import { asArray } from "../../utils/arrayUtils.js";
import { BEHAVIOR_MODIFIES } from "../flowNode.js";
import Transform from "./transform.js";

/**
 * @param {import("../../view/view.js").default} view
 * @param {"x" | "y"} channel
 */
export function getLocusGenome(view, channel = "x") {
    if (channel !== "x" && channel !== "y") {
        throw new Error("Invalid channel: " + channel);
    }
    const scale = view.getScaleResolution(channel).getScale();
    const genome = "genome" in scale ? scale.genome() : undefined;
    if (!genome) {
        throw new Error(
            "LinearizeGenomicCoordinate transform requires a locus scale!"
        );
    }
    return genome;
}

export default class LinearizeGenomicCoordinate extends Transform {
    get behavior() {
        return BEHAVIOR_MODIFIES;
    }

    /**
     *
     * @param {import("../../spec/transform.js").LinearizeGenomicCoordinateParams} params
     * @param {import("../../view/view.js").default} view
     */
    constructor(params, view) {
        super(params, view);
        this.params = params;

        const genome = getLocusGenome(view, params.channel);

        const chromAccessor = this.createFieldAccessor(params, "chrom");
        const posAccessors = this.createFieldAccessors(params, "pos");
        const as = asArray(params.as);

        if (posAccessors.length != as.length) {
            throw new Error(
                'The number of "pos" and "as" elements must be equal!'
            );
        }

        const offsetParam = asArray(params.offset);

        /** @type {number[]} */
        let posOffsets;

        if (offsetParam.length == 0) {
            posOffsets = new Array(posAccessors.length).fill(0);
        } else if (offsetParam.length == 1) {
            posOffsets = new Array(posAccessors.length).fill(offsetParam[0]);
        } else if (offsetParam.length == posAccessors.length) {
            posOffsets = offsetParam;
        } else {
            throw new Error(
                `Invalid "offset" parameter: ${JSON.stringify(params.offset)}!`
            );
        }

        // Serialize offsets so untyped spec values remain data in generated code.
        const setter = new Function(
            "datum",
            "chromOffset",
            "posAccessors",
            as
                .map(
                    (a, i) =>
                        `datum[${JSON.stringify(
                            a
                        )}] = chromOffset + +posAccessors[${i}](datum) - ${JSON.stringify(
                            posOffsets[i]
                        )};`
                )
                .join("\n")
        );

        /** @type {any} */
        let lastChrom;
        let chromOffset = 0;

        /** @param {string | number} chrom */
        const getChromOffset = (chrom) => {
            if (chrom !== lastChrom) {
                chromOffset = genome.cumulativeChromPositions.get(chrom);
                if (chromOffset === undefined) {
                    return;
                }
                lastChrom = chrom;
            }

            return chromOffset;
        };

        /** @param {Record<string, any>} datum */
        this.handle = (datum) => {
            const chrom = chromAccessor(datum);
            const chromOffset = getChromOffset(chrom);
            if (chromOffset === undefined) {
                throw new Error(
                    `Unknown chromosome/contig "${chrom}" in datum: ${JSON.stringify(datum)}`
                );
            }
            setter(datum, chromOffset, posAccessors);
            this._propagate(datum);
        };
    }
}
