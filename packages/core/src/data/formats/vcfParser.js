/**
 * @param {string} header
 * @returns {Promise<import("@gmod/vcf").default>}
 */
export async function createVcfParser(header) {
    const VCFParser = (await import("@gmod/vcf")).default;
    // @ts-ignore - The constructor type does not accept its documented options.
    return new VCFParser({ header });
}

/**
 * Copies the parser's fields into a plain dataflow record and materializes
 * the lazy sample accessor.
 *
 * @param {import("@gmod/vcf").Variant} parsed
 * @returns {import("./vcfTypes.js").ParsedVariant}
 */
export function materializeVcfVariant(parsed) {
    return { ...parsed.toJSON(), SAMPLES: parsed.SAMPLES() };
}

/**
 * @param {string[]} lines
 * @param {import("@gmod/vcf").default} parser
 * @returns {import("./vcfTypes.js").ParsedVariant[]}
 */
export function parseVcfLines(lines, parser) {
    return lines.map((line) => materializeVcfVariant(parser.parseLine(line)));
}
