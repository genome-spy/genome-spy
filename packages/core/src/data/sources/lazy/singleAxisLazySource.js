import { coversDomain } from "../../columnar/domainCoverage.js";
import DataSource from "../dataSource.js";

/** @typedef {import("../../columnar/block.js").Block} Block */
/** @typedef {Block | import("../sourcePublication.js").ResidentBlock} WindowBlock */
/** @typedef {import("../../dataReadout.js").Datum[][] | WindowBlock} WindowData */

/**
 * @typedef {Partial<Record<import("../../../spec/channel.js").PrimaryPositionalChannel, number[]>>} DataReadinessRequest
 */

/**
 * @typedef {{isDataReadyForDomain: (request: DataReadinessRequest) => boolean}} DataReadinessCheckable
 */

/**
 * Base class for data sources that listen a domain and propagate data lazily.
 *
 * @abstract
 * @implements {DataReadinessCheckable}
 */
export default class SingleAxisLazySource extends DataSource {
    /**
     * Domain/layout listeners are registered lazily in activate(), not in the
     * constructor. The view hierarchy can compute layout while initialization
     * is still waiting for fonts, and eager lazy loading would let data reach
     * text marks before their font metrics are available.
     */
    #listening = false;

    /** @type {() => void} */
    #fireDomainChanged;

    /**
     * Coverage of the latest published batch, not merely a finished fetch.
     * @type {number[] | undefined}
     * @protected
     */
    _lastLoadedDomain;

    /**
     * @param {import("../../../view/view.js").default} view
     * @param {import("../../../spec/channel.js").PrimaryPositionalChannel} channel
     */
    constructor(view, channel) {
        super(view);

        if (!channel) {
            throw new Error(
                `No channel has been specified for the lazy data source. Must be either "x" or "y".`
            );
        } else if (channel !== "x" && channel !== "y") {
            throw new Error(
                `Invalid channel specified for the lazy data source: ${channel}. Must be either "x" or "y"`
            );
        }

        /** @type {import("../../../spec/channel.js").PrimaryPositionalChannel}  */
        this.channel = channel;

        this.scaleResolution = this.view.getScaleResolution(channel);
        if (!this.scaleResolution) {
            const sentences = [
                `The lazy data source cannot find a resolved scale for channel "${channel}".`,
            ];
            if (!isUnitViewLike(this.view)) {
                sentences.push(
                    `Make sure the view has a "shared" scale resolution as it is not a unit view.`
                );
            }

            throw new Error(sentences.join(" "));
        }

        this.#fireDomainChanged = () => {
            if (!this.disposed && this.view.isVisible()) {
                // Axis-only sources may use resolutions that expose only a
                // numeric domain. Genomic sources receive the complex
                // chromosome/position domain when it is available.
                this.#requestCurrentDomainData(
                    this.scaleResolution.getDomain()
                );
            }
        };
    }

    /**
     * Starts reacting to domain and layout changes. This is called by the
     * shared data-source loading lifecycle after fonts and graphics
     * initialization are ready for incoming data.
     */
    activate() {
        if (this.#listening) {
            return;
        }

        this.#listening = true;
        this.scaleResolution.addEventListener(
            "domain",
            this.#fireDomainChanged
        );
        this.registerDisposer(() =>
            this.scaleResolution.removeEventListener(
                "domain",
                this.#fireDomainChanged
            )
        );
        this.view.context.addBroadcastListener(
            "layoutComputed",
            this.#fireDomainChanged
        );
        this.registerDisposer(() =>
            this.view.context.removeBroadcastListener(
                "layoutComputed",
                this.#fireDomainChanged
            )
        );
    }

    /**
     * Convenience getter for genome.
     *
     * @protected
     */
    get genome() {
        const scale = this.scaleResolution.getScale();
        if ("genome" in scale) {
            const genome = scale.genome();
            if (genome) {
                return genome;
            }
        }
        throw new Error("No genome has been defined!");
    }

    /**
     * Listen to the domain change event and update data when the covered windows change.
     *
     * @param {number[]} domain Linearized domain
     * @param {import("../../../spec/genome.js").ChromosomalLocus[]} complexDomain Chrom/Pos domain
     * @abstract
     */
    onDomainChanged(domain, complexDomain) {
        // Override me
    }

    /**
     * TODO: Get rid of this method.
     * Rendering should be requested by the collector.
     *
     * @protected
     */
    requestRender() {
        // An awfully hacky way.
        this.view.context.animator.requestRender();
    }

    async load() {
        // Stay pending until the first viewport has been read.
        this.reset();
    }

    /**
     * Clears propagated data and its coverage after the source's backing data
     * has become unavailable or changed.
     */
    invalidateData() {
        this._lastLoadedDomain = undefined;
        this.reset();
    }

    /**
     * The declared top-level output before field requirements are applied.
     * @protected
     * @returns {readonly string[] | undefined}
     */
    get declaredFieldNames() {
        return undefined;
    }

    /**
     * Publish one file batch as rows, local columns or a retained window.
     * @param {WindowData} data
     * @param {number[]} [loadedDomain] Continuous interval covered by the batch.
     * @param {import("../sourceMetadata.js").SourceMetadata} [metadata]
     * @protected
     */
    publishData(
        data,
        loadedDomain = this.scaleResolution.getDomain(),
        metadata
    ) {
        this._lastLoadedDomain = Array.from(loadedDomain);
        this.reset();

        const fieldNames = this.declaredFieldNames;
        /** @type {import("../../../types/flowBatch.js").FileBatch} */
        const file = { type: "file", ...(fieldNames && { fieldNames }) };
        if (Array.isArray(data)) {
            this.publishFileRows(file, data);
        } else if ("accept" in data) {
            this.complete({
                status: "resident",
                id: data.accept(file, this._lastLoadedDomain),
                loadedDomain,
                metadata,
            });
            return;
        } else {
            this.publishBlock(file, data);
        }

        this.complete({ status: "ready", loadedDomain, metadata });
    }

    /**
     * Requests data for the specified domain when the source does not have it.
     *
     * @param {number[]} domain
     */
    ensureDataForDomain(domain) {
        if (!this.isDataReadyForDomain({ [this.channel]: domain })) {
            this.requestDataForDomain(domain);
        }
    }

    /** @param {DataReadinessRequest} [request] */
    ensureViewportData(request) {
        const domain = this.#viewportDomain(request);
        if (domain) this.ensureDataForDomain(domain);
    }

    /** @param {DataReadinessRequest} [request] */
    isViewportReady(request) {
        const domain = this.#viewportDomain(request);
        return (
            !!domain && this.isDataReadyForDomain({ [this.channel]: domain })
        );
    }

    /** @param {DataReadinessRequest} [request] */
    #viewportDomain(request) {
        return request
            ? request[this.channel]
            : this.scaleResolution.getDomain();
    }

    /**
     * Returns the continuous interval covered by the latest data batch.
     *
     * @returns {number[] | undefined}
     */
    get publicationCoverage() {
        return this._lastLoadedDomain ?? null;
    }

    getLoadedDomain() {
        return this._lastLoadedDomain;
    }

    isDataReady() {
        return (
            super.isDataReady() &&
            this._lastLoadedDomain !== undefined &&
            this.isDataReadyForDomain({
                [this.channel]: this._lastLoadedDomain,
            })
        );
    }

    /**
     * Requests data for the specified domain.
     *
     * @param {number[]} domain
     */
    requestDataForDomain(domain) {
        this.#requestCurrentDomainData(domain);
    }

    /**
     * @param {number[]} domain
     */
    #requestCurrentDomainData(domain) {
        const complexDomain =
            "getComplexDomain" in this.scaleResolution
                ? this.scaleResolution.getComplexDomain()
                : undefined;
        this.onDomainChanged(
            domain,
            /** @type {import("../../../spec/genome.js").ChromosomalLocus[]} */
            (complexDomain)
        );
    }

    /**
     * @param {DataReadinessRequest} request
     * @returns {boolean}
     */
    isDataReadyForDomain(request) {
        const domain = request[this.channel];
        return !!domain && this.covers(domain);
    }

    /** @returns {number | undefined} Assembly bound for genomic interval reads. */
    get coverageGenomeSize() {
        return undefined;
    }

    /** @param {number[]} domain @param {number[]} [coverage] @protected */
    covers(domain, coverage = this._lastLoadedDomain) {
        return (
            !!coverage &&
            coversDomain(coverage, domain, this.coverageGenomeSize)
        );
    }
}

/**
 * Unit views expose `getMarkType()`, while container and helper views do not.
 *
 * @param {import("../../../view/view.js").default} view
 * @returns {view is import("../../../view/unitView.js").default}
 */
function isUnitViewLike(view) {
    return typeof (/** @type {any} */ (view).getMarkType) == "function";
}
