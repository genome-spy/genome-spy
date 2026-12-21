import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import TabixSource from "./tabixSource.js";

export default class TabixTsvSource extends TabixSource {
    get label() {
        return "tabixSource";
    }
}

registerBuiltInLazyDataSource("tabix", TabixTsvSource);
