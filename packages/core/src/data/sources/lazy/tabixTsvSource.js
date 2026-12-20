import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import TabixSource from "./tabixSource.js";

export default class TabixTsvSource extends TabixSource {
    get label() {
        return "tabixSource";
    }
}

/**
 * @param {import("../../../spec/data.js").LazyDataParams} params
 * @returns {params is import("../../../spec/data.js").TabixTsvData}
 */
function isTabixTsvSource(params) {
    return params?.type == "tabix";
}

registerBuiltInLazyDataSource(isTabixTsvSource, TabixTsvSource);
