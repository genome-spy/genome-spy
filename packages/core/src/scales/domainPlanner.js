import { INDEX, LOCUS } from "./scaleResolutionConstants.js";
import {
    toInternalIndexLikeDataDomain,
    toInternalIndexLikeInterval,
} from "./indexLikeDomainUtils.js";
import { hasIntervalSelectionBindingInScope } from "./selectionDomainUtils.js";
import { parseCoordinates } from "../genome/parseCoordinates.js";
import { fromComplexInterval } from "../genome/scaleLocus.js";
import createDomain from "../utils/domainArray.js";
import {
    collectConfiguredDomainExprRefs,
    resolveConfiguredDomainValue,
} from "./domainExpressions.js";
import { getAccessorDomainKey, isScaleAccessor } from "../encoder/accessor.js";
import { getEncoderAccessors } from "../encoder/encoder.js";
import { getPrimaryChannel } from "../encoder/channels.js";
import {
    hasExplicitLocusUpperBound,
    isChromosomalLocusInterval,
} from "../genome/genome.js";

/*
 * Domain planning decides what domain a shared scale should use before the
 * scale instance is configured.
 *
 * "Planning" means collecting the participating members, separating literal
 * configured domains from selection-driven domains, validating that the shared
 * scale is not asked to mix incompatible sources, and producing the final union
 * that will be applied to the scale.
 */

/**
 * @typedef {import("../utils/domainArray.js").DomainArray} DomainArray
 * @typedef {import("../spec/scale.js").ComplexDomain} ComplexDomain
 * @typedef {import("../spec/scale.js").ScalarDomain} ScalarDomain
 * @typedef {import("../spec/scale.js").SelectionDomainRef} SelectionDomainRef
 * @typedef {import("../types/selectionTypes.js").IntervalSelection} IntervalSelection
 * @typedef {import("../spec/parameter.js").ExprRef} ExprRef
 * @typedef {import("./scaleResolution.js").ScaleResolutionMember} ScaleResolutionMember
 * @typedef {{ channel: import("../spec/channel.js").ChannelWithScale, type: import("../spec/channel.js").Type, domain: import("../spec/scale.js").Scale["domain"] }} ConfiguredDomainSource
 * @typedef {import("../paramRuntime/viewParamRuntime.js").default} ViewParamRuntime
 * @typedef {(member: ScaleResolutionMember) => import("../data/viewportDomain.js").ViewportConstraint[]} ViewportConstraintsGetter
 * @typedef {import("../genome/genome.js").default} Genome
 * @typedef {(assembly: import("../spec/scale.js").Scale["assembly"] | undefined) => number[]} GetLocusExtent
 * @typedef {{
 *   param: string,
 *   encoding: "x" | "y",
 *   hasInitial: boolean,
 *   runtime: ViewParamRuntime,
 * }} SelectionDomainLinkInfo
 */

/**
 * @param {Iterable<ScaleResolutionMember>} members
 * @param {ConfiguredDomainSource} [viewLevelDomain]
 * @returns {Generator<ConfiguredDomainSource>}
 */
export function* getDomainSources(members, viewLevelDomain) {
    if (viewLevelDomain?.domain !== undefined) yield viewLevelDomain;

    for (const { channel, channelDef, contributesToDomain } of members) {
        const domain = channelDef.scale?.domain;
        if (contributesToDomain && domain !== undefined) {
            yield { channel, type: channelDef.type, domain };
        }
    }
}

/**
 * @param {any} domain
 * @returns {domain is import("../spec/scale.js").ViewportDomainRef}
 */
export function isViewportDomainRef(domain) {
    return (
        typeof domain === "object" &&
        domain !== null &&
        !Array.isArray(domain) &&
        domain.source === "viewport"
    );
}

/**
 * Bind the declarations shared by scale initialization and live updates.
 * @param {Set<ScaleResolutionMember>} members
 * @param {ConfiguredDomainSource | undefined} viewLevelDomain
 * @param {(expr: ExprRef) => import("../paramRuntime/types.js").ExprRefFunction} createExpression
 * @param {SelectionDomainLinkInfo | undefined} link The validated selection link, if configured.
 * @param {Genome} [genome] Resolved assembly for locus scales.
 */
export function bindConfiguredDomain(
    members,
    viewLevelDomain,
    createExpression,
    link,
    genome
) {
    const sources = Array.from(
        getDomainSources(members, viewLevelDomain).filter(
            (source) => !isViewportDomainRef(source.domain)
        ),
        ({ type, domain }) => {
            // Normalize only authored literals, before evaluating expressions.
            if (typeof domain === "string") {
                domain = normalizeLiteralInterval(domain, genome, "domain");
            } else if (
                isSelectionDomainRef(domain) &&
                domain.initial !== undefined
            ) {
                domain = {
                    ...domain,
                    initial: normalizeLiteralInterval(
                        domain.initial,
                        genome,
                        "domain.initial"
                    ),
                };
            }
            return { type, domain };
        }
    );

    /** @type {Map<string, import("../paramRuntime/types.js").ExprRefFunction>} */
    const expressions = new Map();
    for (const { domain } of sources) {
        for (const ref of collectConfiguredDomainExprRefs(domain)) {
            if (!expressions.has(ref.expr)) {
                expressions.set(ref.expr, createExpression(ref));
            }
        }
    }

    return {
        members,
        link,
        expressions: Array.from(expressions.values()),
        /**
         * @param {boolean} includeSelectionInitial
         * @param {IntervalSelection} [selection]
         */
        read(includeSelectionInitial, selection) {
            const interval = link && selection?.intervals[link.encoding];
            const hasInterval =
                interval?.length === 2 && interval[0] !== interval[1];
            /** @type {DomainArray | undefined} */
            let domain;

            for (const { type, domain: declaration } of sources) {
                let contribution;
                if (isSelectionDomainRef(declaration)) {
                    if (hasInterval) {
                        // Selection intervals already use internal coordinates.
                        contribution = createDomain(
                            type,
                            fromComplexInterval(genome, interval)
                        );
                    } else if (includeSelectionInitial && declaration.initial) {
                        contribution = resolveConfiguredIntervalDomain(
                            type,
                            declaration.initial,
                            genome
                        );
                    } else {
                        continue;
                    }
                } else {
                    contribution = resolveConfiguredIntervalDomain(
                        type,
                        resolveConfiguredDomainValue(declaration, (expr) =>
                            expressions.get(expr.expr)
                        ),
                        genome
                    );
                }
                domain = domain ? domain.extendAll(contribution) : contribution;
            }
            return domain;
        },
    };
}

/**
 * @param {ScalarDomain | ComplexDomain | string} value
 * @param {Genome | undefined} genome
 * @param {"domain" | "domain.initial" | "zoom.extent"} property
 * @returns {ScalarDomain | ComplexDomain}
 */
export function normalizeLiteralInterval(value, genome, property) {
    if (Array.isArray(value)) {
        if (genome) validateLocusEndpoints(value, property);
        return value;
    }
    if (typeof value !== "string") {
        throw new Error(`${property} must be a literal interval.`);
    }
    if (!genome)
        throw new Error(
            `Coordinate strings in ${property} require a locus scale.`
        );

    const result = parseCoordinates(value, { contigs: genome.chromosomes });
    if (result.kind !== "coordinate") {
        const reason =
            result.kind === "invalid-coordinate"
                ? result.message
                : "Expected a chromosome name or coordinates.";
        throw new Error(
            `Invalid locus ${property} ${JSON.stringify(value)}: ${reason}`
        );
    }

    // The parser returns a half-open interval. Authored endpoint arrays are inclusive.
    const [start, end] = result.interval;
    return [start, { chrom: end.chrom, pos: end.pos - 1 }];
}

/**
 * @param {ScalarDomain | ComplexDomain} interval
 * @param {string} property
 */
function validateLocusEndpoints(interval, property) {
    if (
        !isChromosomalLocusInterval(interval) &&
        !interval.every((value) => typeof value === "number")
    ) {
        throw new Error(
            `Locus ${property} endpoints must be numbers or objects with a chromosome and optional position.`
        );
    }
}

/**
 * Resolve link metadata without evaluating ordinary expressions or converting
 * locus coordinates before assemblies and scale dependencies are initialized.
 * @param {Set<ScaleResolutionMember>} members
 * @param {ConfiguredDomainSource | undefined} viewLevelDomain
 * @param {(paramName: string) => ViewParamRuntime} resolveRuntime
 * @returns {SelectionDomainLinkInfo | undefined}
 */
export function resolveSelectionDomainInfo(
    members,
    viewLevelDomain,
    resolveRuntime
) {
    let literal = false;
    /** @type {SelectionDomainLinkInfo | undefined} */
    let link;
    for (const { channel, domain } of getDomainSources(
        members,
        viewLevelDomain
    )) {
        if (isViewportDomainRef(domain)) continue;
        if (!isSelectionDomainRef(domain)) {
            literal = true;
            continue;
        }
        const encoding = resolveSelectionDomainChannel(channel, domain);
        const runtime = resolveRuntime(domain.param);
        if (
            link &&
            (link.runtime !== runtime ||
                link.param !== domain.param ||
                link.encoding !== encoding)
        ) {
            throw new Error(
                "Conflicting selection domain references on a shared scale: " +
                    link.param +
                    "." +
                    link.encoding +
                    " vs " +
                    domain.param +
                    "." +
                    encoding +
                    "."
            );
        }
        link = {
            runtime,
            param: domain.param,
            encoding,
            hasInitial:
                (link?.hasInitial ?? false) || domain.initial !== undefined,
        };
    }
    if (link && literal)
        throw new Error(
            "Cannot mix selection-driven and literal configured domains on a shared scale."
        );
    return link;
}

/**
 * @param {import("../spec/channel.js").Type} type
 * @param {ScalarDomain | ComplexDomain | string} interval
 * @param {Genome | undefined} genome
 * @returns {DomainArray}
 */
function resolveConfiguredIntervalDomain(type, interval, genome) {
    if (!Array.isArray(interval)) {
        throw new Error(
            "A scale domain expression must return an array. Coordinate strings must be literal locus domains."
        );
    }

    if (type === LOCUS) validateLocusEndpoints(interval, "domain");

    const numericDomain = fromComplexInterval(genome, interval);
    // TODO: support Vega-Lite-style `unionWith` domains.
    const internalDomain =
        type === LOCUS &&
        isChromosomalLocusInterval(interval) &&
        !hasExplicitLocusUpperBound(interval)
            ? numericDomain
            : toInternalIndexLikeInterval(type, numericDomain);

    return createDomain(type, internalDomain);
}

/**
 * Fails fast when a selection-driven scale domain ends up sharing the same
 * scale resolution as the interval selection that drives it. This typically
 * happens when an overview/detail spec forgets to make the linked positional
 * scale independent.
 *
 * @param {Set<ScaleResolutionMember>} members
 * @param {SelectionDomainLinkInfo | undefined} selectionRef
 */
export function validateSharedSelectionDomain(members, selectionRef) {
    if (
        !selectionRef ||
        members.size < 2 ||
        !members
            .values()
            .some((member) =>
                hasIntervalSelectionBindingInScope(member.view, selectionRef)
            )
    ) {
        return;
    }

    const viewPaths = Array.from(
        new Set(
            Array.from(members)
                .filter((member) => member.contributesToDomain)
                .map(
                    (member) =>
                        member.view.getPathString?.() ??
                        member.view.name ??
                        "(unknown)"
                )
        )
    );

    throw new Error(
        `Selection domain reference "${selectionRef.param}.${selectionRef.encoding}" cannot use a shared ${selectionRef.encoding} scale when the same interval selection is defined in that shared view group (${viewPaths.join(", ")}). ` +
            `This creates a feedback loop between brushing and the scale domain. ` +
            `Make the linked ${selectionRef.encoding} scale independent, for example with ` +
            `"resolve": { "scale": { "${selectionRef.encoding}": "independent" } } on the common ancestor.`
    );
}

/**
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @param {SelectionDomainRef} domainRef
 * @returns {"x" | "y"}
 */
function resolveSelectionDomainChannel(channel, domainRef) {
    if (domainRef.encoding) {
        return domainRef.encoding;
    }

    const primaryChannel = getPrimaryChannel(channel);
    if (primaryChannel === "x" || primaryChannel === "y") {
        return primaryChannel;
    }

    throw new Error(
        `Selection domain reference "${domainRef.param}" on channel "${channel}" requires an explicit "encoding" ("x" or "y").`
    );
}

/**
 * @param {any} domain
 * @returns {domain is SelectionDomainRef}
 */
export function isSelectionDomainRef(domain) {
    return (
        typeof domain === "object" &&
        domain !== null &&
        !Array.isArray(domain) &&
        typeof domain.param === "string"
    );
}

/**
 * @param {Set<ScaleResolutionMember>} members
 * @param {import("../spec/channel.js").Type} type
 * @param {(member: ScaleResolutionMember) => import("../types/encoder.js").ScaleAccessor[]} getAccessorsForMember
 * @returns {DomainArray | undefined}
 */
export function resolveDataDomain(members, type, getAccessorsForMember) {
    /** @type {Map<import("../data/dataReadout.js").DataReadout | null, Map<string, DomainArray>>} */
    const domainsByReadout = new Map();

    for (const member of members) {
        if (!member.contributesToDomain) {
            continue;
        }

        const accessors = getAccessorsForMember(member);
        if (accessors.length === 0) {
            continue;
        }

        const readout = member.view.getDataReadout();
        const binding =
            readout && member.view.mark.getDomainBinding?.(member.channel);
        const readoutKey = readout ?? null;
        let domains = domainsByReadout.get(readoutKey);
        if (!domains) {
            domains = new Map();
            domainsByReadout.set(readoutKey, domains);
        }

        if (binding) {
            const key = binding.getKey();
            if (!domains.has(key)) {
                domains.set(
                    key,
                    readout.getCachedDomain(key, () => binding.read(readout))
                );
            }
            continue;
        }

        for (const accessor of accessors) {
            if (!readout && !accessor.constant) continue;
            const key = getAccessorDomainKey(accessor, type);
            if (domains.has(key)) continue;

            domains.set(
                key,
                readout
                    ? readout.getDomain(type, accessor)
                    : createDomain(type).extend(accessor({}))
            );
        }
    }

    if (domainsByReadout.size === 0) {
        return undefined;
    }

    const domain = createDomain(type);
    for (const domainsForReadout of domainsByReadout.values()) {
        for (const memberDomain of domainsForReadout.values()) {
            domain.extendAll(memberDomain);
        }
    }

    return domain;
}

/**
 * @param {import("../spec/channel.js").Type} type
 * @param {(assembly: import("../spec/scale.js").Scale["assembly"] | undefined) => number[]} getLocusExtent
 * @param {DomainArray | undefined} dataDomain
 * @param {import("../spec/scale.js").Scale["assembly"] | undefined} locusAssembly
 * @returns {any[]}
 */
export function resolveDefaultDomain(
    type,
    getLocusExtent,
    dataDomain,
    locusAssembly
) {
    if (type == LOCUS) {
        return getLocusExtent(locusAssembly);
    }
    if (type == INDEX) {
        return dataDomain?.length
            ? toInternalIndexLikeDataDomain(type, dataDomain)
            : [];
    }
    return dataDomain ?? [];
}

/**
 * @param {ScaleResolutionMember} member
 * @returns {import("../types/encoder.js").ScaleAccessor[]}
 */
export function getDomainAccessors(member) {
    const encoder = member.view.mark.encoders?.[member.channel];
    return encoder
        ? getEncoderAccessors(encoder)
              .filter(isScaleAccessor)
              .filter((accessor) => !accessor.channelDef.domainInert)
        : [];
}
