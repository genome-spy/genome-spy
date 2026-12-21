import { registerBuiltInLazyDataSource } from "./lazyDataSourceRegistry.js";
import TabixSource from "./tabixSource.js";

export default class VcfSource extends TabixSource {
    get label() {
        return "vcfSource";
    }
}

registerBuiltInLazyDataSource("vcf", VcfSource);
