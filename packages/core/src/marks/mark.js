import { isDiscrete } from "vega-scale";
import { inheritSpecOrigin, cloneWithSpecOrigin } from "../utils/specOrigin.js";
import createEncoders, { createEncoder } from "../encoder/encoder.js";
import {
    isChannelWithScale,
    isColorChannel,
    isDiscreteChannel,
    isSecondaryChannel,
    primaryPositionalChannels,
    resolveSecondaryOffset,
} from "../encoder/channels.js";
import {
    findChannelDefWithScale,
    isDatumDef,
    isExprDef,
    isFieldDef,
    isNestedDiscreteOffsetDef,
    isValueDef,
} from "../encoder/channelDef.js";
import { createAccessor } from "../encoder/accessor.js";
import { getCachedOrCall } from "../utils/propertyCacher.js";
import { isScalar } from "../utils/variableTools.js";
import { isExprRef } from "../paramRuntime/exprRef.js";
import { UNIQUE_ID_KEY } from "../data/columnar/kernels/identifierAllocator.js";
import { hasGroupingGaps } from "../genome/indexGapMapping.js";
import { isIndexLikeDomainType } from "../scales/indexLikeDomainUtils.js";
import { getConfiguredMarkDefaults } from "../config/markConfig.js";
import { validatePositionalEndpointCoordinateSpaces } from "./markUtils.js";
import {
    getSelectionPredicateParams,
    expandNamedPredicateCondition,
    getSelectionPredicateTreeParams,
    normalizeSelectionPredicateTree,
    selectionPredicateLeaves,
} from "../selection/selectionPredicateTree.js";
import { normalizeOrderDefinition } from "../selection/order.js";
import { createCategoryIndexer } from "../selection/categorySelection.js";
import { asArray } from "../utils/arrayUtils.js";
import { isInChromeSubtree } from "../view/viewChrome.js";

/**
 * @typedef {"intersects" | "encloses" | "endpoints"} HitTestMode
 * @typedef {"configuration" | "resources" | "resourceExpressions"} RenderingRevisionKind
 * @typedef {object} RenderingRevisionState
 * @prop {number} configuration
 * @prop {number} resources
 * @prop {number} resourceExpressions
 * @prop {Map<string, import("../paramRuntime/types.js").ExprRefFunction>} expressions
 */

/**
 * @typedef {object} MarkDebugState
 * @prop {Record<string, any>} properties
 */

/**
 * @typedef {object} MarkDomainBinding
 * @prop {() => string} getKey Identity of the current domain read on the collector.
 * @prop {(readout: import("../data/dataReadout.js").DataReadout, constraints?: import("../data/viewportDomain.js").ViewportConstraint[]) => import("../utils/domainArray.js").DomainArray} read
 * @prop {string} [viewportError]
 */

/**
 * @typedef {"x" | "y"} TooltipAxis
 * @typedef {object} CellTooltipData
 * @prop {import("../data/dataReadout.js").Datum} datum
 * @prop {{column: number, row: number}} cell
 * @prop {{axis: TooltipAxis, start: number, end: number}[]} axes
 * @prop {(axis: TooltipAxis) => TooltipAxis} scaleAxis
 */

/**
 * Backend-neutral mark configuration, encoders, and data semantics. Rendering
 * backends own any retained state derived from the mark.
 *
 * @template {MarkProps} [P=MarkProps]
 */
export default class Mark {
    /**
     * @typedef {import("../spec/mark.js").MarkProps} MarkProps
     * @typedef {import("../spec/channel.js").Channel} Channel
     * @typedef {Omit<import("../spec/channel.js").Encoding, "retain">} Encoding
     * @typedef {import("../spec/channel.js").ValueDef} ValueDef
     */

    /** @type {RenderingRevisionState | undefined} */
    #renderingRevisionState;

    #encodedDataRevision = 0;

    /** @type {import("../selection/order.js").ConditionalOrder | undefined} */
    #order;

    #orderInitialized = false;

    #requiresSelectionIdentity = false;

    /** Nonvisual predicate input names, including generated legend inputs.
     * @type {Set<string>}
     */
    nonvisualInputs = new Set();

    /**
     * Creates the semantic mark owned by a unit view and resolves its configured
     * property defaults.
     *
     * @param {import("../view/unitView.js").default} unitView
     */
    constructor(unitView) {
        this.unitView = unitView;

        /** @type {Partial<Record<Channel, import("../types/encoder.js").Encoder>>} */
        this.encoders = undefined;

        const specProperties = /** @type {P} */ (
            typeof unitView.spec.mark == "object" ? unitView.spec.mark : {}
        );
        const properties = /** @type {P} */ (
            getConfiguredMarkDefaults(
                unitView.getConfigScopes(),
                unitView.getMarkType(),
                specProperties.style
            )
        );
        const mutableProperties = /** @type {Record<string, any>} */ (
            properties
        );
        for (const [key, value] of Object.entries(specProperties)) {
            if (value !== undefined) {
                mutableProperties[key] = value;
            }
        }

        if (properties.clip === undefined) {
            // Scale resolutions are registered after mark construction. Resolve
            // the default on first use, then make subsequent reads ordinary.
            Object.defineProperty(properties, "clip", {
                configurable: true,
                enumerable: true,
                get() {
                    const clip =
                        primaryPositionalChannels.some((axis) =>
                            unitView
                                .getEncodingScaleResolution(axis)
                                ?.isZoomable()
                        ) ||
                        unitView.neighborScales
                            .values()
                            .some(({ resolution }) => resolution.isZoomable());

                    Object.defineProperty(properties, "clip", {
                        configurable: true,
                        enumerable: true,
                        writable: true,
                        value: clip,
                    });
                    return clip;
                },
            });
        }

        /** @type {P} */
        this.properties = properties;
    }

    /**
     * Supplies domain values that cannot be read by a scalar accessor.
     * @type {((channel: import("../spec/channel.js").ChannelWithScale) => MarkDomainBinding | undefined) | undefined}
     */
    getDomainBinding;

    /**
     * @param {object} _datum
     * @param {number} _index
     * @returns {CellTooltipData | undefined}
     */
    getCellTooltipData(_datum, _index) {
        return undefined;
    }

    /**
     * Returns the cursor definition without evaluating an expression reference.
     *
     * @returns {string | import("../spec/parameter.js").ExprRef | undefined}
     */
    getCursorSpec() {
        return this.properties.cursor;
    }

    /**
     * Returns the current cursor value in the mark's parameter scope.
     *
     * @returns {string | undefined}
     */
    getCursor() {
        const cursor = this.getCursorSpec();
        return isExprRef(cursor)
            ? this.unitView.paramRuntime.evaluateAndGet(cursor)
            : cursor;
    }

    /**
     * Registers a listener for changes to an expression-backed cursor. Static
     * cursor values do not create a subscription.
     *
     * @param {() => void} listener
     * @param {(disposer: () => void) => void} [registerDisposer]
     */
    watchCursor(listener, registerDisposer) {
        const cursor = this.getCursorSpec();
        if (!isExprRef(cursor)) {
            return;
        }

        this.unitView.paramRuntime.watchExpression(cursor, listener, {
            scopeOwned: false,
            registerDisposer,
        });
    }

    /**
     * Returns the default interval-selection relationship for ranged mark
     * instances.
     *
     * @returns {HitTestMode}
     */
    get defaultHitTestMode() {
        return "intersects";
    }

    /**
     * Returns the encoding channels accepted by this mark. Unit views use the
     * list to discard unsupported inherited definitions, and the encoding
     * getter uses it to promote same-named scalar mark properties to value
     * definitions.
     *
     * @returns {Channel[]}
     */
    getSupportedChannels() {
        return [
            "sample",
            "x",
            "y",
            "xOffset",
            "yOffset",
            "color",
            "opacity",
            "search",
            "tooltip",
            "uniqueId",
            "order",
        ];
    }

    /**
     * Applies mark-specific defaults and normalization to a merged encoding.
     * Subclasses may mutate and return the provided object.
     *
     * @param {Encoding} encoding
     * @returns {Encoding}
     */
    fixEncoding(encoding) {
        return encoding;
    }

    /**
     * Returns the default band position for a nested discrete offset channel.
     *
     * @param {string} channel
     * @returns {number}
     * @protected
     */
    getOffsetBand(channel) {
        return 0.5;
    }

    /**
     * Tracks expression-backed properties whose changes require rebuilding
     * encoded mark data.
     *
     * @param {(keyof P)[]} props Properties to track.
     * @protected
     */
    watchEncodedDataExpressions(props) {
        for (const key of props) {
            const prop = this.properties[key];
            if (!isExprRef(prop)) {
                continue;
            }

            this.unitView.paramRuntime.watchExpression(prop, () => {
                const readout = this.unitView.getDataReadout();
                if (!readout?.completed) {
                    return;
                }

                this.#encodedDataRevision++;
                this.unitView.context.animator.requestRender();
            });
        }
    }

    /**
     * Returns the cached normalized encoding. Automatic picking defaults, mark
     * property values, and configured encodings are merged in increasing
     * precedence before mark-specific normalization.
     *
     * @returns {Encoding}
     */
    get encoding() {
        return getCachedOrCall(this, "encoding", () => {
            const configured = this.unitView.getEncoding();
            // Retention belongs to the view. Its wildcard is not a mark definition.
            delete configured.retain;

            /** @type {(property: string) => ValueDef} */
            const propToValueDef = (property) => {
                const value =
                    this.properties[/** @type {keyof MarkProps} */ (property)];
                const definition =
                    isScalar(value) || isExprRef(value) ? { value } : undefined;
                const mark = this.unitView.spec.mark;
                if (
                    definition &&
                    typeof mark === "object" &&
                    mark[/** @type {keyof MarkProps} */ (property)] !==
                        undefined
                ) {
                    inheritSpecOrigin(mark, definition, [property]);
                }
                return definition;
            };

            const propertyValues = Object.fromEntries(
                this.getSupportedChannels()
                    .map(
                        (channel) =>
                            /** @type {[Channel, ValueDef]} */ ([
                                channel,
                                propToValueDef(channel),
                            ])
                    )
                    .filter((entry) => isValueDef(entry[1]))
            );

            /**
             * @param {import("../spec/channel.js").ChannelDef} channelDef
             * @param {Record<string, any>} properties
             */
            const withScaleProperties = (channelDef, properties) => {
                const clone = cloneWithSpecOrigin(channelDef);
                const scaleDef = findChannelDefWithScale(clone);
                if (!scaleDef) {
                    throw new Error(
                        "Cannot add scale properties to an unscaled channel definition."
                    );
                }
                Object.assign(scaleDef, properties);
                return clone;
            };

            /** @type {Encoding} */
            const merged = {
                ...(this.requiresRecordIdentity()
                    ? { uniqueId: { field: UNIQUE_ID_KEY } }
                    : {}),
                ...propertyValues,
                ...configured,
            };
            const mutable = /** @type {Record<string, any>} */ (merged);
            for (const channel of /** @type {Channel[]} */ (
                Object.keys(merged)
            )) {
                if (!isChannelWithScale(channel)) {
                    continue;
                }
                const def = merged[channel];
                const direct = findChannelDefWithScale(def);
                if (direct?.scale !== null) {
                    continue;
                }

                // An explicitly direct secondary datum has its own visual
                // coordinate. A secondary field or expr inherits the primary.
                if (isSecondaryChannel(channel) && isDatumDef(def)) {
                    mutable[channel] = inheritSpecOrigin(def, {
                        value: def.datum,
                    });
                } else if (
                    direct.type === undefined &&
                    !isDiscreteChannel(channel)
                ) {
                    mutable[channel] = withScaleProperties(def, {
                        type: isColorChannel(channel)
                            ? "nominal"
                            : "quantitative",
                    });
                }
            }

            for (const [channel, { resolution }] of this.unitView
                .neighborScales) {
                if (mutable[channel])
                    mutable[channel] = withScaleProperties(mutable[channel], {
                        type: resolution.type,
                    });
            }
            const encoding = this.fixEncoding(merged);
            const internalEncoding = /** @type {Record<string, any>} */ (
                encoding
            );

            for (const primary of primaryPositionalChannels) {
                const secondary = primary == "x" ? "x2" : "y2";
                const primaryOffset = primary == "x" ? "xOffset" : "yOffset";
                const secondaryOffset =
                    primary == "x" ? "x2Offset" : "y2Offset";
                const primaryOffsetDef = internalEncoding[primaryOffset];
                if (isNestedDiscreteOffsetDef(primaryOffsetDef)) {
                    const primaryDef = internalEncoding[primary];
                    const primaryScaleDef =
                        primaryDef && findChannelDefWithScale(primaryDef);
                    const primaryBandDef =
                        /** @type {import("../spec/channel.js").BandMixins | undefined} */ (
                            primaryScaleDef
                        );
                    if (
                        primaryScaleDef &&
                        primaryBandDef &&
                        primaryScaleDef.type != "quantitative" &&
                        primaryBandDef.band == null
                    ) {
                        internalEncoding[primary] = withScaleProperties(
                            primaryDef,
                            { band: 0 }
                        );
                    }

                    const offsetScaleDef =
                        findChannelDefWithScale(primaryOffsetDef);
                    const offsetBandDef =
                        /** @type {import("../spec/channel.js").BandMixins} */ (
                            offsetScaleDef
                        );
                    if (offsetBandDef.band == null) {
                        internalEncoding[primaryOffset] = withScaleProperties(
                            primaryOffsetDef,
                            { band: this.getOffsetBand(primaryOffset) }
                        );
                    }
                }

                const resolved = resolveSecondaryOffset(
                    internalEncoding[primaryOffset],
                    configured[secondaryOffset] ??
                        propToValueDef(secondaryOffset),
                    configured[secondary] != null
                );

                if (typeof resolved == "number") {
                    internalEncoding[secondaryOffset] = { value: resolved };
                } else if (resolved && findChannelDefWithScale(resolved)) {
                    if (
                        !findChannelDefWithScale(
                            internalEncoding[primaryOffset]
                        )
                    ) {
                        throw new Error(
                            secondaryOffset +
                                " requires a scaled " +
                                primaryOffset +
                                " definition."
                        );
                    }
                    /** @type {Record<string, any>} */
                    const scaleProperties = {
                        resolutionChannel: primaryOffset,
                    };
                    if (
                        isNestedDiscreteOffsetDef(resolved) &&
                        (configured[secondaryOffset] == null ||
                            !("band" in resolved) ||
                            resolved.band == null)
                    ) {
                        scaleProperties.band =
                            this.getOffsetBand(secondaryOffset);
                    }
                    internalEncoding[secondaryOffset] = withScaleProperties(
                        resolved,
                        scaleProperties
                    );
                } else {
                    internalEncoding[secondaryOffset] = resolved;
                }
            }

            validatePositionalEndpointCoordinateSpaces(encoding);

            if (encoding.x) {
                encoding.x.buildIndex ??= this.properties.buildIndex ?? true;
            }

            const predicates = this.unitView.spec.predicates ?? {};
            for (const [channel, channelDef] of Object.entries(encoding)) {
                if (!channelDef || !("condition" in channelDef)) {
                    continue;
                }

                const conditions = asArray(channelDef.condition);
                const expanded = conditions.map((condition) =>
                    inheritSpecOrigin(
                        condition,
                        expandNamedPredicateCondition(condition, predicates)
                    )
                );
                if (
                    expanded.some((condition, i) => condition !== conditions[i])
                ) {
                    internalEncoding[channel] = inheritSpecOrigin(channelDef, {
                        ...channelDef,
                        condition: Array.isArray(channelDef.condition)
                            ? expanded
                            : expanded[0],
                    });
                }
            }

            return encoding;
        });
    }

    /**
     * Returns the declarative mark type owned by the unit view.
     *
     * @returns {import("../spec/mark.js").MarkType}
     */
    getType() {
        return this.unitView.getMarkType();
    }

    /**
     * Updates data-derived mark state after the collector completes.
     * Subclasses override this lifecycle hook when needed.
     *
     * @returns {void}
     */
    initializeData() {}

    /**
     * Creates channel encoders from the normalized mark encoding.
     *
     * @returns {void}
     */
    initializeEncoders() {
        this.unitView.validatePointSelectionSources();
        this.encoders = createEncoders(this.unitView, this.encoding);
        this.#bindSelectionFields();
    }

    #bindSelectionFields() {
        const encoders =
            /** @type {Record<string, import("../types/encoder.js").Encoder>} */ (
                this.encoders
            );
        for (const input of this.nonvisualInputs) {
            if (!encoders[input]) this.nonvisualInputs.delete(input);
        }

        const predicates = Object.values(encoders).flatMap(({ branches }) =>
            branches.map(({ predicate }) => predicate)
        );
        const order = this.getOrder();
        if (order) predicates.push(order.predicate);

        const numericInputs = new Map();
        const categoryInputs = new Map();
        for (const channel of ["x", "y"]) {
            const { channelDef: definition, scale } = encoders[channel] ?? {};
            const scaleType = scale?.type;
            if (
                isFieldDef(definition) &&
                "type" in definition &&
                definition.type === "quantitative" &&
                !isDiscrete(scaleType) &&
                !isIndexLikeDomainType(scaleType)
            ) {
                numericInputs.set(definition.field, channel);
            }
        }
        for (const predicate of predicates) {
            if (!predicate.selection) continue;
            for (const leaf of selectionPredicateLeaves(predicate.selection)) {
                if (
                    !("type" in leaf) ||
                    (leaf.type !== "interval" && leaf.type !== "categories")
                )
                    continue;
                const categorical = leaf.type === "categories";
                const inputs = categorical ? categoryInputs : numericInputs;
                for (const projection of leaf.projections) {
                    if (!projection.fieldTarget) continue;
                    if (this.getType() === "raster") {
                        throw new Error(
                            "Raster marks do not support selection field targets."
                        );
                    }
                    let input = inputs.get(projection.field);
                    if (!input) {
                        input =
                            (categorical
                                ? "selectionCategory"
                                : "selectionField") + inputs.size;
                        const definition = inheritSpecOrigin(
                            projection.fieldTarget,
                            {
                                field: projection.field,
                                type: categorical
                                    ? /** @type {const} */ ("nominal")
                                    : /** @type {const} */ ("quantitative"),
                            }
                        );
                        const accessor = createAccessor(
                            /** @type {Channel} */ (input),
                            definition,
                            this.unitView.paramRuntime
                        );
                        encoders[input] = createEncoder(
                            accessor,
                            () => undefined
                        );
                        if (categorical) {
                            encoders[input].categoryIndexer =
                                createCategoryIndexer();
                        }
                        inputs.set(projection.field, input);
                        this.nonvisualInputs.add(input);
                    }
                    projection.input = input;
                }
            }
        }
    }

    get selectionEncoding() {
        return this.encoding;
    }

    /**
     * Returns the normalized conditional order metadata for this mark. Inert
     * definitions are folded away before selection dependencies are retained.
     *
     * @returns {import("../selection/order.js").ConditionalOrder | undefined}
     */
    getOrder() {
        if (!this.#orderInitialized) {
            this.#order = normalizeOrderDefinition(
                this.encoding.order,
                this.encoding,
                this.unitView.paramRuntime,
                this.defaultHitTestMode,
                (channel) =>
                    this.unitView.getEncodingScaleResolution(channel)?.type,
                (channel) =>
                    this.unitView
                        .getEncodingScaleResolution(channel)
                        ?.getScale()
            );
            this.#orderInitialized = true;
        }
        return this.#order;
    }

    /**
     * Tracks expression and scale dependencies that retained renderers use to
     * decide whether configuration or resources must be refreshed.
     *
     * @param {Iterable<string>} resourceProperties Expression-backed properties
     *      that a retained renderer can update without rebuilding encoded data.
     * @param {{ trackResources?: boolean }} [options] Disable resource tracking
     *      when the renderer only consumes configuration revisions.
     */
    initializeRenderingRevisions(resourceProperties, options = {}) {
        const trackResources = options.trackResources ?? true;
        const previousState = this.#renderingRevisionState;
        const state =
            previousState ??
            (this.#renderingRevisionState = {
                configuration: 0,
                resources: 0,
                resourceExpressions: 0,
                expressions: new Map(),
            });

        /**
         * @param {string | import("../spec/parameter.js").ExprRef} expression
         * @param {"configuration" | "resources"} kind
         */
        const watchExpression = (expression, kind) => {
            const key =
                kind +
                ":" +
                (isExprRef(expression) ? expression.expr : expression);
            if (state.expressions.has(key)) {
                return;
            }
            const evaluate = this.unitView.paramRuntime.watchExpression(
                expression,
                () => {
                    state[kind]++;
                    if (kind === "resources") state.resourceExpressions++;
                    this.unitView.context.animator.requestRender();
                }
            );
            state.expressions.set(key, evaluate);
        };
        if (!previousState) {
            const scales = new Set();
            for (const [channel, encoder] of Object.entries(this.encoders)) {
                for (const branch of encoder.branches ?? []) {
                    const channelDef = branch.accessor.channelDef;
                    if (isExprDef(channelDef)) {
                        watchExpression(channelDef, "configuration");
                    }
                    // Text values and branch selection determine retained glyph
                    // geometry, even when other constants use GPU uniforms.
                    const kind =
                        channel === "text" ? "configuration" : "resources";
                    if (!trackResources && kind === "resources") {
                        continue;
                    }
                    for (const param of getSelectionPredicateParams(
                        branch.predicate
                    )) {
                        watchExpression(param, kind);
                    }
                    const values = [
                        isValueDef(channelDef) ? channelDef.value : undefined,
                        isDatumDef(channelDef) ? channelDef.datum : undefined,
                    ];
                    for (const value of values) {
                        if (isExprRef(value)) {
                            watchExpression(value, kind);
                        }
                    }
                }

                if (trackResources && encoder.scale) {
                    const channelDef = findChannelDefWithScale(
                        encoder.channelDef
                    );
                    const resolutionChannel =
                        channelDef?.resolutionChannel ?? channel;
                    if (isChannelWithScale(resolutionChannel)) {
                        const resolution =
                            this.unitView.getEncodingScaleResolution(
                                resolutionChannel
                            );
                        if (resolution && !scales.has(resolution)) {
                            const mapping = resolution.getMappingRef();
                            let gapMode = hasGroupingGaps(mapping.get()?.props);
                            this.unitView.registerDisposer(
                                mapping.subscribe(() => {
                                    state.resources++;
                                    const next = hasGroupingGaps(
                                        mapping.get()?.props
                                    );
                                    if (next !== gapMode) state.configuration++;
                                    gapMode = next;
                                })
                            );
                            scales.add(resolution);
                        }
                    }
                }
            }
        }

        if (!trackResources) {
            return;
        }

        // A retained renderer may have initialized configuration revisions
        // before an immediate renderer starts consuming order resources.
        for (const param of this.getOrder()?.params ?? []) {
            watchExpression(param, "resources");
        }

        for (const property of resourceProperties) {
            const value = /** @type {Record<string, any>} */ (this.properties)[
                property
            ];
            if (isExprRef(value)) {
                watchExpression(value, "resources");
            }
        }
    }

    /**
     * Returns a renderer-facing revision, or zero before tracking is initialized.
     * Resource expressions exclude mapping-only changes so renderers can retain
     * unrelated live values during scale navigation.
     *
     * @param {RenderingRevisionKind} kind
     * @returns {number}
     */
    getRenderingRevision(kind) {
        return this.#renderingRevisionState?.[kind] ?? 0;
    }

    /**
     * Returns the live property's existing subscribed evaluator for capture.
     *
     * @param {import("../spec/parameter.js").ExprRef} expression
     * @returns {import("../paramRuntime/types.js").ExprRefFunction}
     */
    getRenderingExpression(expression) {
        const evaluate = this.#renderingRevisionState?.expressions.get(
            "resources:" + expression.expr
        );
        if (!evaluate) {
            throw new Error(
                "Rendering expression has not been initialized: " +
                    expression.expr
            );
        }
        return evaluate;
    }

    /**
     * Returns the revision of data rebuilt because an expression-backed mark
     * property changed.
     *
     * @returns {number}
     */
    getEncodedDataRevision() {
        return this.#encodedDataRevision;
    }

    /**
     * Finalizes identity after sibling selection declarations are registered.
     * Only the unscaled ID channel changes; positional encodings remain intact.
     */
    initializeRecordIdentity() {
        const runtime = this.unitView.paramRuntime;
        this.#requiresSelectionIdentity =
            !isInChromeSubtree(this.unitView) &&
            Object.entries(this.encoding).some(
                ([channel, definition]) =>
                    definition &&
                    "condition" in definition &&
                    (channel !== "order" ||
                        definition.condition?.value !== definition.value) &&
                    asArray(definition.condition).some((condition) =>
                        getSelectionPredicateTreeParams(
                            normalizeSelectionPredicateTree(condition)
                        ).some((name) => {
                            const capability =
                                runtime.findSelectionCapability(name);
                            const type =
                                capability?.type ??
                                runtime.findValue(name)?.type;
                            return type === "single" || type === "multi";
                        })
                    )
            );

        if (this.requiresRecordIdentity() && !("uniqueId" in this.encoding)) {
            this.encoding.uniqueId = { field: UNIQUE_ID_KEY };
        }
    }

    /**
     * Native point selections store membership by internal row ID, even when
     * picking is disabled. Generated guides inherit parameters for formatting,
     * but must not acquire selection-only clones, indexes, or GPU attributes.
     * Dataflow and encoding preparation use this same decision.
     * @returns {boolean}
     */
    requiresRecordIdentity() {
        return (
            this.isPickingParticipant() ||
            (!isInChromeSubtree(this.unitView) &&
                (this.#requiresSelectionIdentity ||
                    this.unitView.paramRuntime.hasPointSelections({
                        inherited: true,
                        recordsOnly: true,
                    })))
        );
    }

    /**
     * Returns whether this mark is enabled for picking throughout its layout
     * ancestry.
     *
     * @returns {boolean}
     */
    isPickingParticipant() {
        if (
            this.properties.tooltip === null &&
            !this.unitView.paramRuntime.hasPointSelections({ inputOnly: true })
        ) {
            return false;
        }

        for (const view of this.unitView.getLayoutAncestors()) {
            if (!view.isPickingSupported()) {
                return false;
            }
        }

        return true;
    }

    /**
     * Returns configured and defaulted mark properties for debug snapshots.
     *
     * @returns {MarkDebugState}
     */
    getDebugState() {
        return {
            properties: { ...this.properties },
        };
    }
}
