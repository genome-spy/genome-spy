import Mark from "./mark.js";
import {
    applyColorToPaintChannel,
    fixCoveragePositional,
    fixHalfOpenRangedText,
} from "./markUtils.js";
import { primaryPositionalChannels } from "../encoder/channels.js";
import { requestFont } from "../fonts/textMetrics.js";
import { resolveInitOnlyExprRef } from "../paramRuntime/paramUtils.js";

/** @extends {Mark<import("../spec/mark.js").TextProps>} */
export default class TextMark extends Mark {
    /** @type {boolean} */
    #fitToBand;

    /** @param {import("../view/unitView.js").default} unitView */
    constructor(unitView) {
        super(unitView);
        this.#fitToBand =
            resolveInitOnlyExprRef(
                unitView.paramRuntime,
                this.properties.fitToBand,
                "Reactive text fitToBand changes are not supported.",
                (dispose) => unitView.registerDisposer(dispose)
            ) ?? false;
        this.fontMeasurement = requestFont(
            unitView.context.textMetrics,
            this.properties
        );
    }

    initializeEncoders() {
        const firstInitialization = !this.encoders;
        super.initializeEncoders();

        // Property expressions may depend on scales contributed by sibling views.
        if (firstInitialization) {
            this.watchEncodedDataExpressions(["text", "logoLetters"]);
        }
    }

    /** @returns {import("../spec/channel.js").Channel[]} */
    getSupportedChannels() {
        return [
            ...super.getSupportedChannels(),
            "x2",
            "y2",
            "x2Offset",
            "y2Offset",
            "size",
            "fill",
            "fillOpacity",
            "text",
            "angle",
        ];
    }

    /**
     * @param {import("../spec/channel.js").Encoding} encoding
     * @returns {import("../spec/channel.js").Encoding}
     */
    fixEncoding(encoding) {
        if (!encoding.fill) {
            applyColorToPaintChannel(encoding, "fill");
        }
        delete encoding.color;

        for (const channel of primaryPositionalChannels) {
            if (this.#fitToBand) {
                fixCoveragePositional(encoding, channel);
            } else {
                fixHalfOpenRangedText(encoding, channel);
            }
        }
        return encoding;
    }
}
