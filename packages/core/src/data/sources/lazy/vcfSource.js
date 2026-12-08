import TabixSource from "./tabixSource.js";
import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import { createVcfParser, parseVcfLines } from "../../formats/vcfParser.js";

/** @type {readonly (keyof import("../../formats/vcfTypes.js").ParsedVariant)[]} */
const vcfFieldNames = [
    "CHROM",
    "POS",
    "ID",
    "REF",
    "ALT",
    "QUAL",
    "FILTER",
    "INFO",
    "FORMAT",
    "SAMPLES",
];

/**
 * @extends {TabixSource<ReturnType<import("@gmod/vcf").Variant["toJSON"]>, import("@gmod/vcf").default>}
 */
export default class VcfSource extends TabixSource {
    get label() {
        return "vcfSource";
    }

    get declaredFieldNames() {
        return vcfFieldNames;
    }

    /**
     * @param {string} header
     * @returns {Promise<import("@gmod/vcf").default>}
     */
    async _createParser(header) {
        return await createVcfParser(header);
    }

    /** @returns {(lines: string[], parser: import("@gmod/vcf").default) => ReturnType<import("@gmod/vcf").Variant["toJSON"]>[]} */
    _createWindowParser() {
        return this.shouldLoadField("SAMPLES")
            ? parseVcfLines
            : (lines, parser) =>
                  lines.map((line) => parser.parseLine(line).toJSON());
    }
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").VcfData}
 */
function isVcfSource(params) {
    return params?.type == "vcf";
}

registerBuiltInLazyDataSource(isVcfSource, VcfSource);
