import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import TabixSource from "./tabixSource.js";

export default class Gff3Source extends TabixSource {
    get label() {
        return "gff3Source";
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
