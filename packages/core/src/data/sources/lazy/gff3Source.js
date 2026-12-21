import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import TabixSource from "./tabixSource.js";

export default class Gff3Source extends TabixSource {
    get label() {
        return "gff3Source";
    }
}

registerBuiltInLazyDataSource("gff3", Gff3Source);
