import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import TabixSource from "./tabixSource.js";

/**
 * @extends {TabixSource<import("gff-nostream").GFF3Feature, import("gff-nostream")>}
 */
export default class Gff3Source extends TabixSource {
    get label() {
        return "gff3Source";
    }

    /**
     * @param {string} header
     * @returns {Promise<import("gff-nostream")>}
     */
    async _createParser(header) {
        return await import("gff-nostream");
    }

    /**
     * @param {string[]} lines
     * @param {import("gff-nostream")} gff
     */
    _parseFeatures(lines, gff) {
        // Tabix already provides complete lines with their terminators removed.
        const records = [];
        for (const line of lines) {
            if (line.startsWith("##FASTA") || line.startsWith(">")) break;
            if (line && !line.startsWith("#")) {
                records.push({ line, hasEscapes: line.includes("%") });
            }
        }
        return gff.parseRecords(records);
    }
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").Gff3Data}
 */
function isGff3Source(params) {
    return params?.type == "gff3";
}

registerBuiltInLazyDataSource(isGff3Source, Gff3Source);
