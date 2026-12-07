import { buildScaleWgsl } from "../scales/scaleWgsl.js";
import HASH_TABLE_WGSL, {
    emitHashLookupFunction,
    hashLookupFunctionName,
} from "../../wgsl/hashTable.wgsl.js";
import { evaluateShaderConditionals } from "../../wgsl/conditionals.js";
import { formatLiteral } from "../../wgsl/literals.js";
import { __DEV__ } from "../../utils/dev.js";
import {
    gapShaderInputs,
    hasGroupingGaps,
    GROUPING_GAPS_WGSL,
} from "../scales/groupingGaps.js";
import { rangeVec2 } from "../scales/scaleEmitUtils.js";
import {
    DOMAIN_MAP_COUNT_PREFIX,
    DOMAIN_MAP_PREFIX,
    intervalSelectionActiveName,
    intervalSelectionBoundsName,
    RANGE_COUNT_PREFIX,
    RANGE_TABLE_PREFIX,
    DOMAIN_MAP_TABLE_PREFIX,
    RANGE_SAMPLER_PREFIX,
    RANGE_TEXTURE_PREFIX,
    SCALED_FUNCTION_PREFIX,
    SELECTION_BUFFER_PREFIX,
    SELECTION_CHECKER_PREFIX,
    SELECTION_COUNT_PREFIX,
    SELECTION_EMPTY_PREFIX,
    SELECTION_PREFIX,
} from "../../wgsl/prefixes.js";
import { buildScaledFunction } from "../scales/scaleCodegen.js";
import {
    buildVisibilityPredicate,
    emitPredicateExpression,
} from "./visibilityPredicate.js";

/**
 * @typedef {import("../../index.d.ts").ChannelConfigResolved} ChannelConfigResolved
 */

/**
 * Extra GPU resources (textures/samplers/buffers) required by a mark.
 *
 * @typedef {object} ExtraResourceDef
 * @prop {string} name
 * @prop {"texture"|"sampler"|"buffer"} kind
 * @prop {"vertex"|"fragment"|"all"} [visibility]
 * @prop {string} [wgslName]
 * @prop {"float"|"uint"|"sint"} [sampleType]
 * @prop {"2d"|"2d-array"} [dimension]
 * @prop {"filtering"|"non-filtering"} [samplerType]
 * @prop {"read-only-storage"|"uniform"} [bufferType]
 * @prop {string} [wgslType]
 * @prop {"extraTexture"|"extraSampler"|"extraBuffer"} role
 */

/**
 * Selection predicate wiring info emitted into WGSL.
 *
 * @typedef {import("../programs/internal/selectionResources.js").SelectionDef} SelectionDef
 */

/**
 * Inputs needed to generate WGSL and bind group layout for a mark.
 *
 * @typedef {object} ShaderBuildParams
 * @prop {import("./channelIR.js").CompiledMarkChannels} compiledChannels
 * @prop {{ name: string, type: import("../../types.js").ScalarType, components: 1|2|4, arrayLength?: number }[]} uniformLayout
 * @prop {string} shaderBody
 * @prop {Map<string, import("../programs/internal/packedSeriesLayout.js").PackedSeriesLayoutEntry>} [packedSeriesLayout]
 * @prop {SelectionDef[]} [selectionDefs]
 * @prop {import("../../index.d.ts").VisibilityPredicate} [visibleWhen]
 * @prop {import("../../index.d.ts").MarkOrder} [order]
 * @prop {Record<string, import("../../index.d.ts").ScalarSlotConfig>} [scalarSlots]
 * @prop {ExtraResourceDef[]} [extraResources]
 * @prop {import("../../index.d.ts").MarkConfig["placementIndex"]} [placementIndex]
 */

/**
 * Resource list used for debug output and validation.
 *
 * @typedef {{ name: string, role: "series"|"sharedSeries"|"scaleTables"|"rangeTexture"|"rangeSampler"|"extraTexture"|"extraSampler"|"extraBuffer" }} ResourceLayoutEntry
 */

/**
 * Generated WGSL and corresponding binding/layout metadata.
 *
 * @typedef {{ shaderCode: string, resourceBindings: GPUBindGroupLayoutEntry[], resourceLayout: ResourceLayoutEntry[] }} ShaderBuildResult
 */

/**
 * Builds WGSL shader code and bind group layout entries for a mark.
 * This is pure string generation and does not touch the GPU.
 *
 * @param {ShaderBuildParams} params
 * @returns {ShaderBuildResult}
 */
export function buildMarkShader({
    compiledChannels,
    uniformLayout,
    shaderBody,
    packedSeriesLayout,
    selectionDefs = [],
    visibleWhen,
    order,
    scalarSlots = {},
    extraResources = [],
    placementIndex,
}) {
    const { channels, channelIRs, channelNames, inputNames, cellPredicates } =
        compiledChannels;
    const drawPlacement =
        placementIndex &&
        "source" in placementIndex &&
        placementIndex.source === "draw";
    // Dynamic shader generation: each mark variant emits only the helpers it
    // needs. This keeps WGSL small, avoids unused bindings, and lets us
    // specialize per-mark scale logic without a single "uber" shader.

    // Storage buffers are bound after the uniform buffer (binding 0). We keep
    // their order stable so the pipeline layout matches the generated WGSL.
    /** @type {GPUBindGroupLayoutEntry[]} */
    const resourceBindings = [];
    /** @type {ResourceLayoutEntry[]} */
    const resourceLayout = [];

    // WGSL snippets are accumulated and stitched together at the end. This
    // keeps generator logic readable and makes it easy to add/remove blocks.
    /** @type {string[]} */
    const bufferDecls = [];

    /** @type {string[]} */
    const bufferReaders = [];

    /** @type {string[]} */
    const channelFns = [];

    /** @type {string[]} */
    const selectionFns = [];

    /** @type {string[]} */
    const extraDecls = [];

    /**
     * Emit a pass-through getScaled_* wrapper when no scale logic is needed.
     *
     * @param {import("./channelIR.js").ChannelIR} channelIR
     * @param {string} [functionName]
     * @returns {string}
     */
    function emitPassthroughFunction(channelIR, functionName = channelIR.name) {
        const returnType =
            channelIR.outputComponents === 1
                ? channelIR.outputScalarType
                : `vec${channelIR.outputComponents}<f32>`;
        return `fn ${SCALED_FUNCTION_PREFIX}${functionName}(i: u32) -> ${returnType} { return ${channelIR.rawValueExpr}; }`;
    }

    let bindingIndex = 1;
    const vertexComputeVisibility =
        GPUShaderStage.VERTEX | GPUShaderStage.COMPUTE;
    const seriesChannelIRs = channelIRs.filter(
        (channelIR) => channelIR.sourceKind === "series"
    );
    const ordinalRangeChannelIRs = channelIRs.filter(
        (channelIR) => channelIR.needsOrdinalRange
    );
    const domainMapChannelIRs = channelIRs.filter(
        (channelIR) => channelIR.needsDomainMap
    );
    const gapChannels = channelIRs.filter((ir) =>
        hasGroupingGaps(ir.channel.scale)
    );
    const hasGaps = gapChannels.length > 0;
    if (
        hasGaps ||
        ordinalRangeChannelIRs.length ||
        domainMapChannelIRs.length
    ) {
        const binding = bindingIndex++;
        const readInFragment = channelIRs.some(
            (ir) =>
                ir.sourceKind === "fragment" &&
                (ir.needsDomainMap || ir.needsOrdinalRange)
        );
        resourceBindings.push({
            binding,
            visibility:
                vertexComputeVisibility |
                (readInFragment ? GPUShaderStage.FRAGMENT : 0),
            buffer: { type: "read-only-storage" },
        });
        resourceLayout.push({ name: "scaleTables", role: "scaleTables" });
        bufferDecls.push(
            `@group(1) @binding(${binding}) var<storage, read> scaleTables: array<u32>;`
        );
    }
    const rangeTextureChannelIRs = channelIRs.filter(
        (channelIR) => channelIR.useRangeTexture
    );
    const uniformNames = new Set(uniformLayout.map(({ name }) => name));
    const channelIRByName = new Map(
        channelIRs.map((channelIR) => [channelIR.name, channelIR])
    );
    /** @param {string} name */
    const getSelectionInput = (name) =>
        channelIRByName.get(
            cellPredicates ? cellPredicates.fields.get(name)?.name : name
        );
    const selectionDefsByName = new Map(
        selectionDefs.map((def) => [def.name, def])
    );
    const predicateInputs = {
        channelIRs,
        channelNames,
        inputNames,
        scalarSlots,
        selectionDefs,
    };
    const visibilityPredicate = buildVisibilityPredicate({
        ...predicateInputs,
        predicate: visibleWhen,
        functionName:
            order || hasGaps ? "isInstanceVisibleBase" : "isInstanceVisible",
    });
    const orderPredicate = order
        ? buildVisibilityPredicate({
              ...predicateInputs,
              predicate: order.when,
              functionName: "isInstanceOrderMatch",
          })
        : "";
    const gapChecks = gapChannels.map(({ name, channel, sharedScaleName }) => {
        const { geometry, placement } = gapShaderInputs(
            name,
            channel.scale,
            sharedScaleName
        );
        return `groupingGapsFit(${rangeVec2(name, sharedScaleName)}, ${geometry}, ${placement})`;
    });
    const instanceVisibility =
        order || hasGaps
            ? /* wgsl */ `
fn isInstanceVisible(i: u32) -> bool {
    if (!isInstanceVisibleUnordered(i)) { return false; }
    ${
        order
            ? /* wgsl */ `
    if (globals.orderPass == 0u) { return true; }
    let matches = isInstanceOrderMatch(i);
    return ((globals.orderPass & 3u) == 1u && matches) ||
        ((globals.orderPass & 3u) == 2u && !matches);
    `
            : "return true;"
    }
}

fn isInstanceVisibleUnordered(i: u32) -> bool {
    if (!isInstanceVisibleBase(i)) { return false; }
    ${hasGaps ? `if (!(${gapChecks.join(" && ")})) { return false; }` : ""}
    return true;
}
`
            : "";

    /**
     * @param {SelectionDef} def
     * @returns {string}
     */
    function emitSelectionPredicate(def) {
        const fnName = `${SELECTION_CHECKER_PREFIX}${def.name}`;
        const uniqueId = channelIRByName.get("uniqueId");
        if (
            __DEV__ &&
            def.type === "single" &&
            def.membershipUsed !== false &&
            !uniqueId
        ) {
            throw new Error(
                `Selection "${def.name}" requires a uniqueId channel.`
            );
        }
        switch (def.type) {
            case "single": {
                return /* wgsl */ `
fn ${fnName}(i: u32, allowEmpty: bool) -> bool {
    let selected = u32(params.${SELECTION_PREFIX}${def.name});
    if (allowEmpty && selected == 0u) { return true; }
    if (selected == 0u) { return false; }
    let id = ${uniqueId?.rawValueExpr ?? "0u"};
    return id == selected;
}
fn ${SELECTION_EMPTY_PREFIX}${def.name}(i: u32) -> bool {
    return params.${SELECTION_PREFIX}${def.name} == 0u;
}
`;
            }
            case "multi": {
                const input = getSelectionInput(def.input ?? "uniqueId");
                const bufferName = SELECTION_BUFFER_PREFIX + def.name;
                const lookupName = hashLookupFunctionName(bufferName);
                return /* wgsl */ `
fn ${fnName}(i: u32, allowEmpty: bool) -> bool {
    let count = u32(params.${SELECTION_COUNT_PREFIX}${def.name});
    if (allowEmpty && count == 0u) { return true; }
    if (count == 0u) { return false; }
    let id = ${input?.rawValueExpr ?? "0u"};
    return ${lookupName}(id, arrayLength(&${bufferName})) != HASH_NOT_FOUND;
}
fn ${SELECTION_EMPTY_PREFIX}${def.name}(i: u32) -> bool {
    return params.${SELECTION_COUNT_PREFIX}${def.name} == 0u;
}
`;
            }
            case "interval": {
                const components = def.components ?? [];
                const projections = def.projections ?? [];
                const projectionFns = projections.map(
                    (projection, projectionIndex) => {
                        const componentIndex = components.indexOf(
                            projection.component
                        );
                        const {
                            value,
                            secondary,
                            readPackedBound = (/** @type {string} */ field) =>
                                field,
                        } = "position" in projection
                            ? cellPredicates.position(projection.position)
                            : {
                                  value: getSelectionInput(projection.input)
                                      ?.rawValueExpr,
                                  secondary:
                                      projection.secondaryInput &&
                                      getSelectionInput(
                                          projection.secondaryInput
                                      )?.rawValueExpr,
                              };
                        if (componentIndex < 0 || !value) {
                            throw new Error(
                                `Selection "${def.name}" has an unresolved projection input or component.`
                            );
                        }
                        const active = intervalSelectionActiveName(
                            def.name,
                            componentIndex
                        );
                        const bounds = intervalSelectionBoundsName(
                            def.name,
                            componentIndex
                        );
                        const packed = projection.inputComponents === 2;
                        /** @param {string} a @param {string} b */
                        const le = (a, b) =>
                            packed ? `hpLessEq(${a}, ${b})` : `(${a} <= ${b})`;
                        /** @param {string} a @param {string} b */
                        const lt = (a, b) =>
                            packed ? `hpLess(${a}, ${b})` : `(${a} < ${b})`;
                        const lo = packed ? "lo" : "min(bound.x, bound.y)";
                        const hi = packed ? "hi" : "max(bound.x, bound.y)";
                        const boundsSetup = packed
                            ? `    let bound0 = ${readPackedBound(`params.${bounds}.xy`)};
    let bound1 = ${readPackedBound(`params.${bounds}.zw`)};
    let lo = select(bound1, bound0, hpLessEq(bound0, bound1));
    let hi = select(bound0, bound1, hpLessEq(bound0, bound1));`
                            : `    let bound = params.${bounds};`;
                        let test;
                        if (!secondary) {
                            test = `${le(lo, value)} && ${lt(value, hi)}`;
                        } else if (projection.hitTest === "encloses") {
                            test = `${le(lo, "datumLo")} && ${le("datumHi", hi)}`;
                        } else if (projection.hitTest === "endpoints") {
                            test = `(${le(lo, "datum0")} && ${lt("datum0", hi)}) || (${le(lo, "datum1")} && ${lt("datum1", hi)})`;
                        } else {
                            test = `${lt(lo, "datumHi")} && ${lt("datumLo", hi)}`;
                        }
                        const datumSetup = secondary
                            ? `    let datum0 = ${value};
    let datum1 = ${secondary};
    let datumLo = select(datum1, datum0, ${le("datum0", "datum1")});
    let datumHi = select(datum0, datum1, ${le("datum0", "datum1")});`
                            : "";
                        return /* wgsl */ `
fn ${fnName}_p${projectionIndex}(i: u32) -> bool {
    if (params.${active} == 0u) { return false; }
${boundsSetup}
${datumSetup}
    return ${lt(lo, hi)} && (${test});
}
`;
                    }
                );
                return /* wgsl */ `
fn ${SELECTION_EMPTY_PREFIX}${def.name}(i: u32) -> bool {
    return ${components.map((_, index) => `params.${intervalSelectionActiveName(def.name, index)} == 0u`).join(" || ") || "true"};
}
${projectionFns.join("\n")}
`;
            }
            default: {
                throw new Error(
                    `Selection "${def.name}" has unsupported type "${def.type}".`
                );
            }
        }
    }

    /**
     * @param {import("./channelIR.js").ChannelIR} channelIR
     * @param {string} baseFunctionName
     * @returns {string}
     */
    function emitConditionalWrapper(channelIR, baseFunctionName) {
        const { name, outputComponents, outputScalarType } = channelIR;
        const returnType =
            outputComponents === 1
                ? outputScalarType
                : `vec${outputComponents}<f32>`;
        const conditions = channelIR.channel.conditions ?? [];
        const clauses = conditions.map((condition) => {
            const selectionExpression = emitPredicateExpression(
                condition.when,
                selectionDefsByName
            );
            if (condition.channelName) {
                return `    if (${selectionExpression}) { return ${SCALED_FUNCTION_PREFIX}${condition.channelName}(i); }`;
            }
            const literal = formatLiteral(
                outputComponents === 1 ? outputScalarType : "f32",
                outputComponents,
                condition.value
            );
            return `    if (${selectionExpression}) { return ${literal}; }`;
        });
        return /* wgsl */ `
fn ${SCALED_FUNCTION_PREFIX}${name}(i: u32) -> ${returnType} {
${clauses.join("\n")}
    return ${SCALED_FUNCTION_PREFIX}${baseFunctionName}(i);
}
`;
    }

    // Only explicit gapped ranges need a conditional raw peer accessor.
    const gapPeers = new Set(
        channelIRs
            .filter(
                (ir) =>
                    ir.channel.scale?.type === "index" &&
                    hasGroupingGaps(ir.channel.scale)
            )
            .map((ir) => ir.channel.scale.gapPeer)
            .filter((peer) => peer !== undefined)
    );
    for (const peer of gapPeers) {
        const ir = channelIRByName.get(peer);
        if (!ir)
            throw new Error(`Unknown grouping-gap peer channel "${peer}".`);
        const rawKey = (
            /** @type {import("./channelIR.js").ChannelIR} */ branch
        ) => {
            if (branch.channel.scale?.type !== "index") return "fallback";
            if (branch.inputComponents === 2) return branch.rawValueExpr;
            const value = `u32(${branch.rawValueExpr})`;
            return `vec2<u32>(${value} >> 12u, ${value} & 4095u)`;
        };
        const clauses = (ir.channel.conditions ?? []).map((condition) => {
            const predicate = emitPredicateExpression(
                condition.when,
                selectionDefsByName
            );
            const value = condition.channelName
                ? rawKey(channelIRByName.get(condition.channelName))
                : "fallback";
            return `    if (${predicate}) { return ${value}; }`;
        });
        channelFns.push(`fn gapPeer_${peer}(i: u32, fallback: vec2<u32>) -> vec2<u32> {
${clauses.join("\n")}
    return ${rawKey(ir)};
}`);
    }

    // Literal formatting is centralized so constants always match the expected
    // WGSL types (e.g., float literals use ".0" when appropriate).

    const definedSymbols = new Set();
    for (const name of Object.keys(channels)) {
        definedSymbols.add(`${name}_DEFINED`);
    }
    if (gapChannels.some(({ channel }) => channel.scale.type === "band"))
        definedSymbols.add("BAND_GAPS_ENABLED");
    if (placementIndex) {
        definedSymbols.add("PLACEMENT_ENABLED");
        if (drawPlacement) {
            definedSymbols.add("DRAW_PLACEMENT");
        }
    }

    // First pass: series-backed channels must map to packed series buffers and
    // emit read_* accessors.
    const packedSeriesEntries = packedSeriesLayout ?? new Map();

    // Internal invariant: packed series is required when series channels exist.
    if (
        __DEV__ &&
        seriesChannelIRs.length > 0 &&
        packedSeriesEntries.size === 0
    ) {
        throw new Error(
            "Packed series layout is required for series channels."
        );
    }

    if (
        seriesChannelIRs.some(
            ({ name }) => packedSeriesEntries.get(name)?.shared
        )
    ) {
        const binding = bindingIndex++;
        resourceBindings.push({
            binding,
            visibility: vertexComputeVisibility,
            buffer: { type: "read-only-storage" },
        });
        resourceLayout.push({ name: "sharedSeries", role: "sharedSeries" });
        bufferDecls.push(
            `@group(1) @binding(${binding}) var<storage, read> sharedSeries: array<u32>;`
        );
    }

    if (
        seriesChannelIRs.some(
            ({ name }) => !packedSeriesEntries.get(name)?.shared
        )
    ) {
        const binding = bindingIndex++;
        resourceBindings.push({
            binding,
            visibility: vertexComputeVisibility,
            buffer: { type: "read-only-storage" },
        });
        resourceLayout.push({ name: "series", role: "series" });
        bufferDecls.push(
            `@group(1) @binding(${binding}) var<storage, read> series: array<u32>;`
        );
    }

    for (const channelIR of seriesChannelIRs) {
        const { name } = channelIR;
        if (channelIR.inputComponents > 1 && channelIR.scalarType !== "f32") {
            const allowPackedU32 =
                channelIR.scalarType === "u32" &&
                channelIR.inputComponents === 2 &&
                channelIR.scaleType === "index";
            if (!allowPackedU32) {
                throw new Error(
                    `Channel "${name}" does not support non-f32 vector inputs.`
                );
            }
        }

        const layoutEntry = packedSeriesEntries.get(name);
        if (__DEV__ && !layoutEntry) {
            throw new Error(
                `Packed series layout is missing entry for "${name}".`
            );
        }
        if (__DEV__ && layoutEntry.scalarType !== channelIR.scalarType) {
            throw new Error(
                `Packed series type mismatch for "${name}". Expected ${channelIR.scalarType}, got ${layoutEntry.scalarType}.`
            );
        }
        if (__DEV__ && layoutEntry.components !== channelIR.inputComponents) {
            throw new Error(
                `Packed series component mismatch for "${name}". Expected ${channelIR.inputComponents}, got ${layoutEntry.components}.`
            );
        }
        const { offset, stride, components, scalarType, bits, shared } =
            layoutEntry;
        if (shared) {
            const perWord = 4 / shared.bytes;
            const width = shared.bytes * 8;
            const word = `sharedSeries[sharedSeries[${shared.slot}u] + i / ${perWord}u]`;
            const value =
                scalarType === "f32"
                    ? `bitcast<f32>(${word})`
                    : perWord === 1
                      ? word
                      : `extractBits(${word}, (i % ${perWord}u) * ${width}u, ${width}u)`;
            bufferReaders.push(`fn read_${name}(i: u32) -> ${scalarType} {
    return ${value};
}`);
            continue;
        }
        const type =
            components === 1 ? scalarType : `vec${components}<${scalarType}>`;
        const loads = Array.from(
            { length: components },
            (_, c) => `series[base${c ? ` + ${c}u` : ""}]`
        );
        const words =
            components === 1
                ? loads[0]
                : `vec${components}<u32>(${loads.join(", ")})`;
        const value = bits
            ? `extractBits(${words}, ${bits.shift}u, ${bits.width}u)`
            : scalarType === "u32"
              ? words
              : `bitcast<${type}>(${words})`;
        bufferReaders.push(`fn read_${name}(i: u32) -> ${type} {
    let base = ${offset}u + i * ${stride}u;
    return ${value};
}`);
    }

    if (selectionDefs.length > 0) {
        if (
            selectionDefs.some((def) =>
                def.projections?.some(
                    (projection) => projection.inputComponents === 2
                )
            )
        ) {
            selectionFns.push(/* wgsl */ `
fn hpLessEq(a: vec2<u32>, b: vec2<u32>) -> bool {
    return a.x < b.x || (a.x == b.x && a.y <= b.y);
}
fn hpLess(a: vec2<u32>, b: vec2<u32>) -> bool {
    return a.x < b.x || (a.x == b.x && a.y < b.y);
}
`);
        }
        for (const def of selectionDefs) {
            selectionFns.push(emitSelectionPredicate(def));
        }
    }

    for (const channelIR of ordinalRangeChannelIRs) {
        const { name } = channelIR;
        const scalar = channelIR.outputScalarType;
        const vector = channelIR.outputComponents !== 1;
        const type = vector ? "vec4<f32>" : scalar;
        const load = vector
            ? "vec4<u32>(scaleTables[offset], scaleTables[offset + 1u], scaleTables[offset + 2u], scaleTables[offset + 3u])"
            : "scaleTables[offset]";
        bufferReaders.push(`fn readRange_${name}(index: u32) -> ${type} {
    let offset = params.${RANGE_TABLE_PREFIX}${name} + index * ${vector ? 4 : 1}u;
    return ${!vector && scalar === "u32" ? load : `bitcast<${type}>(${load})`};
}`);
    }

    // Color ramps are stored as textures so interpolation matches d3 in
    // non-RGB color spaces when requested.
    for (const channelIR of rangeTextureChannelIRs) {
        const { name } = channelIR;
        const textureBinding = bindingIndex++;
        resourceBindings.push({
            binding: textureBinding,
            visibility:
                GPUShaderStage.VERTEX |
                GPUShaderStage.FRAGMENT |
                GPUShaderStage.COMPUTE,
            texture: { sampleType: "float" },
        });
        resourceLayout.push({ name, role: "rangeTexture" });
        bufferDecls.push(
            `@group(1) @binding(${textureBinding}) var ${RANGE_TEXTURE_PREFIX}${name}: texture_2d<f32>;`
        );

        const samplerBinding = bindingIndex++;
        resourceBindings.push({
            binding: samplerBinding,
            visibility:
                GPUShaderStage.VERTEX |
                GPUShaderStage.FRAGMENT |
                GPUShaderStage.COMPUTE,
            sampler: { type: "filtering" },
        });
        resourceLayout.push({ name, role: "rangeSampler" });
        bufferDecls.push(
            `@group(1) @binding(${samplerBinding}) var ${RANGE_SAMPLER_PREFIX}${name}: sampler;`
        );
    }

    // Extra resources are mark-specific bindings (e.g., font atlas, glyph
    // metrics, dash patterns) that sit outside the generic channel/scale
    // pipeline and must be wired explicitly.
    for (const extra of extraResources) {
        const binding = bindingIndex++;
        const visibility =
            extra.visibility === "vertex"
                ? GPUShaderStage.VERTEX
                : extra.visibility === "fragment"
                  ? GPUShaderStage.FRAGMENT
                  : GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
        const wgslName = extra.wgslName ?? extra.name;

        if (extra.kind === "buffer") {
            resourceBindings.push({
                binding,
                visibility,
                buffer: { type: extra.bufferType ?? "read-only-storage" },
            });
            resourceLayout.push({ name: extra.name, role: extra.role });
            const addressSpace =
                extra.bufferType === "uniform" ? "uniform" : "storage, read";
            extraDecls.push(
                `@group(1) @binding(${binding}) var<${addressSpace}> ${wgslName}: ${extra.wgslType ?? "array<f32>"};`
            );
            continue;
        }

        if (extra.kind === "texture") {
            const dimension = extra.dimension ?? "2d";
            const sampleType = extra.sampleType ?? "float";
            const wgslSampleType =
                sampleType === "uint"
                    ? "u32"
                    : sampleType === "sint"
                      ? "i32"
                      : "f32";
            const wgslType =
                dimension === "2d-array"
                    ? `texture_2d_array<${wgslSampleType}>`
                    : `texture_2d<${wgslSampleType}>`;

            resourceBindings.push({
                binding,
                visibility,
                texture: {
                    sampleType,
                    viewDimension: dimension === "2d-array" ? "2d-array" : "2d",
                },
            });
            resourceLayout.push({ name: extra.name, role: extra.role });
            extraDecls.push(
                `@group(1) @binding(${binding}) var ${wgslName}: ${wgslType};`
            );
            continue;
        }

        if (extra.kind === "sampler") {
            resourceBindings.push({
                binding,
                visibility,
                sampler: { type: extra.samplerType ?? "filtering" },
            });
            resourceLayout.push({ name: extra.name, role: extra.role });
            extraDecls.push(
                `@group(1) @binding(${binding}) var ${wgslName}: sampler;`
            );
        }
    }

    // Every source kind shares the same scale and conditional accessor path.
    for (const channelIR of channelIRs) {
        const { name } = channelIR;
        const hasConditions = (channelIR.channel.conditions?.length ?? 0) > 0;
        const baseFunctionName = hasConditions ? `${name}_base` : name;
        const mappingName = channelIR.transparentOnNonFinite
            ? `${name}_finite`
            : baseFunctionName;
        if (channelIR.needsScaleFunction) {
            channelFns.push(
                buildScaledFunction({
                    name,
                    functionName: mappingName,
                    scaleDef: channelIR.scaleDef,
                    rawValueExpr: channelIR.rawValueExpr,
                    scalarType: channelIR.scalarType,
                    inputComponents: channelIR.inputComponents,
                    outputComponents: channelIR.outputComponents,
                    outputScalarType: channelIR.outputScalarType,
                    scaleConfig: channelIR.channel.scale,
                    sharedScaleName: channelIR.sharedScaleName,
                    useRangeTexture: channelIR.useRangeTexture,
                    domainMapName: channelIR.needsDomainMap
                        ? `${DOMAIN_MAP_PREFIX}${name}`
                        : null,
                })
            );
        } else {
            channelFns.push(emitPassthroughFunction(channelIR, mappingName));
        }
        if (channelIR.transparentOnNonFinite) {
            const type = channelIR.outputComponents === 1 ? "f32" : "vec4<f32>";
            channelFns.push(/* wgsl */ `
fn ${SCALED_FUNCTION_PREFIX}${baseFunctionName}(i: u32) -> ${type} {
    if ((bitcast<u32>(${channelIR.rawValueExpr}) & 0x7f800000u) == 0x7f800000u) {
        return ${type}(0.0);
    }
    return ${SCALED_FUNCTION_PREFIX}${mappingName}(i);
}`);
        }
        if (hasConditions) {
            channelFns.push(
                emitConditionalWrapper(channelIR, baseFunctionName)
            );
        }
    }

    // Validate that required helper uniforms (counts) are present.
    if (__DEV__) {
        for (const { name, needsOrdinalRange, needsDomainMap } of channelIRs) {
            if (
                needsOrdinalRange &&
                !uniformNames.has(`${RANGE_COUNT_PREFIX}${name}`)
            ) {
                throw new Error(
                    `Ordinal scale on "${name}" requires uniform "${RANGE_COUNT_PREFIX}${name}".`
                );
            }
            if (
                needsDomainMap &&
                !uniformNames.has(`${DOMAIN_MAP_COUNT_PREFIX}${name}`)
            ) {
                throw new Error(
                    `Scale on "${name}" requires uniform "${DOMAIN_MAP_COUNT_PREFIX}${name}".`
                );
            }
        }
    }

    // Uniform layout is provided by BaseProgram; we emit fields in the same order.
    const uniformFields = uniformLayout
        .map(({ name, type, components, arrayLength }) => {
            const scalar =
                type === "u32" ? "u32" : type === "i32" ? "i32" : "f32";
            const wgslType =
                components === 1
                    ? scalar
                    : components === 2
                      ? `vec2<${scalar}>`
                      : `vec4<${scalar}>`;
            const fieldType =
                arrayLength != null
                    ? // Uniform arrays require 16-byte aligned elements, so we
                      // store scalars in vec4 slots and read `.x` in codegen.
                      `array<vec4<${scalar}>, ${arrayLength}>`
                    : wgslType;
            return `    ${name}: ${fieldType},`;
        })
        .join("\n");

    const requiredScales = new Set(
        channelIRs
            .filter((channelIR) => channelIR.needsScaleFunction)
            .map((channelIR) => channelIR.scaleDef)
    );
    const scalesWgsl = buildScaleWgsl(requiredScales);
    const hashTableBufferNames = [
        ...domainMapChannelIRs.map(
            (channelIR) => DOMAIN_MAP_PREFIX + channelIR.name
        ),
        ...selectionDefs
            .filter((def) => def.type === "multi")
            .map((def) => SELECTION_BUFFER_PREFIX + def.name),
    ];
    const hashLookupFunctions = hashTableBufferNames
        .map((name) => {
            const channel = domainMapChannelIRs.find(
                (ir) => DOMAIN_MAP_PREFIX + ir.name === name
            );
            return channel
                ? emitHashLookupFunction(name, {
                      buffer: "scaleTables",
                      offset: `params.${DOMAIN_MAP_TABLE_PREFIX}${channel.name}.x`,
                      capacity: `params.${DOMAIN_MAP_TABLE_PREFIX}${channel.name}.y`,
                  })
                : emitHashLookupFunction(name);
        })
        .join("\n");
    const needsHashTable = hashTableBufferNames.length > 0;

    // Compose the final WGSL with scale helpers, per-channel accessors,
    // and the mark-specific shader body.
    // Mark shaders specialize shade() with pickingEnabled to return hit coverage
    // independently of paint, retaining their own silhouette and fading rules.
    const pickFns = /* wgsl */ `
fn encodePickId(id: u32) -> vec4<f32> {
    let r = f32(id & 255u);
    let g = f32((id >> 8u) & 255u);
    let b = f32((id >> 16u) & 255u);
    let a = f32((id >> 24u) & 255u);
    return vec4<f32>(r, g, b, a) / 255.0;
}

@fragment
fn fs_pick(in: VSOut) -> @location(0) vec4<f32> {
#if defined(PLACEMENT_ENABLED)
    if (!isInsidePlacementClip(in.pos, in.placementClip)) { discard; }
#endif
    if (in.pickId == 0u) {
        discard;
    }
    let color = shade(in);
    if (pickingEnabled && color.a <= 0.0) {
        discard;
    }
    return encodePickId(in.pickId);
}
`;
    const shaderCode = /* wgsl */ `
// Pipeline specialization keeps picking geometry separate from visible geometry.
override pickingEnabled: bool = false;

struct Globals {
    width: f32,
    height: f32,
    dpr: f32,
    uZero: f32,
    logicalVisibleRect: vec4<f32>,
    cullByVisibleRange: vec4<f32>,
    viewportOrigin: vec2<f32>,
    canvasSize: vec2<f32>,
    placementIndex: u32,
    placementClipMode: u32,
    placementCount: u32,
    orderPass: u32,
    renderTargetOrigin: vec2<f32>,
    renderTargetSize: vec2<f32>,
};

@group(0) @binding(0) var<uniform> globals: Globals;

// A draw can extend past its logical viewport. Project into the active attachment.
fn localPixelToClip(pixel: vec2<f32>) -> vec2<f32> {
    let unit = (globals.viewportOrigin + pixel - globals.renderTargetOrigin) / globals.renderTargetSize;
    return unit * vec2<f32>(2.0, -2.0) + vec2<f32>(-1.0, 1.0);
}

#if defined(PLACEMENT_ENABLED)
@group(2) @binding(0) var<storage, read> placementRectangles: array<vec4<f32>>;

fn getPlacementIndex(i: u32) -> u32 {
#if defined(DRAW_PLACEMENT)
    return globals.placementIndex;
#else
    return u32(getScaled___placementIndex(i));
#endif
}

fn isPlacementVisible(i: u32) -> bool {
    let placementIndex = getPlacementIndex(i);
    if (placementIndex >= globals.placementCount) {
        return false;
    }
    let rect = placementRectangles[placementIndex];
    let bounds = vec4<f32>(
        globals.viewportOrigin + rect.xy * vec2<f32>(globals.width, globals.height),
        globals.viewportOrigin + (rect.xy + rect.zw) * vec2<f32>(globals.width, globals.height)
    );
    return rect.z > 0.0 && rect.w > 0.0 &&
        bounds.x < globals.canvasSize.x && bounds.y < globals.canvasSize.y &&
        bounds.z > 0.0 && bounds.w > 0.0;
}

fn placementClipBounds(i: u32) -> vec4<f32> {
    let placementIndex = getPlacementIndex(i);
    if (placementIndex >= globals.placementCount) {
        return vec4<f32>(-1e9);
    }
    let rect = placementRectangles[placementIndex];
    return vec4<f32>(
        globals.viewportOrigin.x + rect.x * globals.width,
        globals.viewportOrigin.y + rect.y * globals.height,
        globals.viewportOrigin.x + (rect.x + rect.z) * globals.width,
        globals.viewportOrigin.y + (rect.y + rect.w) * globals.height
    );
}

fn applyPlacementPixel(pixel: vec2<f32>, i: u32) -> vec2<f32> {
    let placementIndex = getPlacementIndex(i);
    if (placementIndex >= globals.placementCount) {
        return vec2<f32>(0.0);
    }
    let rect = placementRectangles[placementIndex];
    return rect.xy * vec2<f32>(globals.width, globals.height) + pixel * rect.zw;
}

fn isInsidePlacementClip(position: vec4<f32>, placementClip: vec4<f32>) -> bool {
    // TODO: Add the crop origin before comparing against canvas-space bounds.
    // An offset opacity group can lose marks with clipToPlacement enabled.
    // GenomeSpy's view adapter currently leaves this option unset.
    let logicalPosition = position.xy / globals.dpr;
    return ((globals.placementClipMode & 1u) == 0u ||
        (logicalPosition.x >= placementClip.x && logicalPosition.x <= placementClip.z)) &&
        ((globals.placementClipMode & 2u) == 0u ||
        (logicalPosition.y >= placementClip.y && logicalPosition.y <= placementClip.w));
}

#else
fn isPlacementVisible(i: u32) -> bool {
    return true;
}

fn applyPlacementPixel(pixel: vec2<f32>, i: u32) -> vec2<f32> {
    return pixel;
}

#endif

fn isOutsideVisibleRange(pos: vec2<f32>) -> bool {
    return isOutsideVisibleRangePadded(pos, 0.0);
}

fn isOutsideVisibleRangePadded(pos: vec2<f32>, padding: f32) -> bool {
    return (globals.cullByVisibleRange.x > 0.5 &&
                (pos.x < globals.logicalVisibleRect.x - padding ||
                 pos.x > globals.logicalVisibleRect.z + padding)) ||
           (globals.cullByVisibleRange.y > 0.5 &&
                (pos.y < globals.logicalVisibleRect.y - padding ||
                 pos.y > globals.logicalVisibleRect.w + padding));
}

${scalesWgsl}
${hasGaps ? GROUPING_GAPS_WGSL : ""}
${needsHashTable ? HASH_TABLE_WGSL : ""}

struct Params {
${uniformFields}
};

@group(1) @binding(0) var<uniform> params: Params;

${bufferDecls.join("\n")}

${bufferReaders.join("\n")}

${selectionFns.join("\n")}

${channelFns.join("\n")}

${extraDecls.join("\n")}

${hashLookupFunctions}

${visibilityPredicate}

${orderPredicate}

${instanceVisibility}

fn premultiplyAlpha(color: vec4<f32>) -> vec4<f32> {
    return vec4<f32>(color.rgb * color.a, color.a);
}

${shaderBody}
${pickFns}
`;

    return {
        shaderCode: evaluateShaderConditionals(shaderCode, definedSymbols),
        resourceBindings,
        resourceLayout,
    };
}
