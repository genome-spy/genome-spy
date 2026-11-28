import LoadingStatusRegistry from "../genomeSpy/loadingStatusRegistry.js";
import NamedSource from "./sources/namedSource.js";

/** Owns the active loader registry and scoped named-data updates. */
export default class DataFlow {
    /** @type {Set<import("./sources/dataSource.js").default>} */
    #dataSources;

    /**
     * Registry for source outcomes and root initialization status. The host may replace this.
     *
     * @type {import("../genomeSpy/loadingStatusRegistry.js").default}
     */
    loadingStatusRegistry;

    constructor() {
        /** @type {Set<import("./sources/dataSource.js").default>} */
        this.#dataSources = new Set();

        this.loadingStatusRegistry = new LoadingStatusRegistry();
    }

    get dataSources() {
        return [...this.#dataSources];
    }

    /**
     * @param {import("./sources/dataSource.js").default} dataSource
     */
    addDataSource(dataSource) {
        this.#dataSources.add(dataSource);
    }

    /**
     * @param {import("./sources/dataSource.js").default} dataSource
     */
    removeDataSource(dataSource) {
        dataSource.disposeSubtree();
        this.#dataSources.delete(dataSource);
    }

    /**
     * @param {string} name
     */
    findNamedDataSource(name) {
        /** @type {NamedSource} */
        let namedSource;

        for (const dataSource of this.#dataSources.values()) {
            if (dataSource instanceof NamedSource) {
                if (name === dataSource.identifier) {
                    if (namedSource && namedSource !== dataSource) {
                        throw new Error(
                            `Named data "${name}" is ambiguous across scoped datasets. Use the dataset owner's ViewHandle.datasets.set() method.`
                        );
                    }
                    namedSource = dataSource;
                }
            }
        }

        if (namedSource) {
            return {
                dataSource: namedSource,
            };
        }
    }

    /**
     * Updates a dataset binding and reloads all connected named sources.
     * Omitting data resets the binding to its configured or provider-backed
     * default.
     *
     * @param {import("./namedDataScope.js").NamedDataBinding} binding
     * @param {import("./flowNode.js").Datum[]} [data]
     */
    updateNamedDataBinding(binding, data) {
        binding.beginUpdate();

        if (data === undefined) {
            binding.resetData();
        } else {
            binding.setData(data);
        }

        for (const dataSource of this.#dataSources.values()) {
            if (
                dataSource instanceof NamedSource &&
                dataSource.binding === binding
            ) {
                dataSource.loadSynchronously();
            }
        }
    }
}
