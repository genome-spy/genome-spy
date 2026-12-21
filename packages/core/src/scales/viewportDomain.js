import { positionBounds } from "../encoder/positionBounds.js";
import { isScaleAccessor } from "../encoder/accessor.js";
import {
    getEncoderAccessors,
    getEncoderDataAccessor,
} from "../encoder/encoder.js";
import { primaryPositionalChannels } from "../encoder/channels.js";
import createDomain from "../utils/domainArray.js";
import { isSubtreeLazyReady } from "../view/dataReadiness.js";
import { isContinuous, isDiscrete } from "vega-scale";
import { getDomainSources, isViewportDomainRef } from "./domainPlanner.js";
import { NOMINAL, ORDINAL } from "./scaleResolutionConstants.js";

export { isViewportDomainRef };

const AUTOSCALE_DEBOUNCE = 150;

/**
 * @typedef {import("../spec/scale.js").ViewportDomainRef} ViewportDomainRef
 * @typedef {import("./scaleResolution.js").ScaleResolutionMember} ScaleResolutionMember
 * @typedef {import("./domainPlanner.js").ConfiguredDomainSource} ConfiguredDomainSource
 * @typedef {import("./domainPlanner.js").ViewportConstraintsGetter} ViewportConstraintsGetter
 */

/**
 * Validates viewport-domain sources across all members, including currently
 * inactive members that may become active later.
 *
 * @param {Set<ScaleResolutionMember>} members
 * @param {ConfiguredDomainSource | undefined} viewLevelDomain
 * @returns {ViewportDomainRef["mode"]}
 */
export function validateSharedViewportDomain(members, viewLevelDomain) {
    /** @type {Set<NonNullable<ViewportDomainRef["mode"]>>} */
    const modes = new Set();
    let otherDomain = false;
    for (const { channel, type, domain } of getDomainSources(
        members,
        viewLevelDomain
    )) {
        if (!isViewportDomainRef(domain)) {
            otherDomain = true;
            continue;
        }
        if (type === NOMINAL || type === ORDINAL) {
            throw new Error(
                `Viewport-derived domains require a continuous scale, but channel "${channel}" has type "${type}".`
            );
        }

        const mode = domain.mode ?? "intersect";
        if (mode !== "intersect" && mode !== "contain") {
            throw new Error(`Unknown viewport domain mode: ${mode}.`);
        }
        modes.add(mode);
    }

    if (modes.size && otherDomain) {
        throw new Error(
            "Cannot mix viewport-derived and other configured domains on a shared scale."
        );
    }

    if (modes.size > 1) {
        throw new Error("Cannot mix viewport domain modes on a shared scale.");
    }

    if (modes.size) {
        for (const { view, channel } of members) {
            const error = view.mark.getDomainBinding?.(channel)?.viewportError;
            if (error) throw new Error(error);
        }
    }

    return modes.values().next().value;
}

/**
 * @param {Set<ScaleResolutionMember>} members
 * @param {import("../spec/channel.js").Type} type
 * @param {(member: ScaleResolutionMember) => import("../types/encoder.js").ScaleAccessor[]} getAccessorsForMember
 * @param {ViewportConstraintsGetter} getViewportConstraints
 * @returns {import("../utils/domainArray.js").DomainArray | undefined}
 */
export function resolveVisibleDataDomain(
    members,
    type,
    getAccessorsForMember,
    getViewportConstraints
) {
    const domain = createDomain(type);
    let hasContributors = false;

    for (const member of members) {
        if (!member.contributesToDomain) {
            continue;
        }

        const accessors = getAccessorsForMember(member);
        if (accessors.length === 0) {
            continue;
        }

        const constraints = getViewportConstraints(member);
        const readout = member.view.getDataReadout();
        const binding =
            readout && member.view.mark.getDomainBinding?.(member.channel);
        if (binding) {
            domain.extendAll(binding.read(readout, constraints));
            hasContributors = true;
            continue;
        }
        for (const accessor of accessors) {
            if (readout) {
                domain.extendAll(
                    readout.getViewportDomain(type, accessor, constraints)
                );
                hasContributors = true;
            } else if (accessor.constant) {
                domain.extend(accessor({}));
                hasContributors = true;
            }
        }
    }

    return hasContributors ? domain : undefined;
}

/**
 * @param {ScaleResolutionMember} member
 * @param {import("./scaleResolution.js").default} targetResolution
 * @param {(resolution: import("./scaleResolution.js").default) => boolean} hasDependencyPath
 * @param {ViewportDomainRef["mode"]} mode
 * @returns {import("../data/viewportDomain.js").ViewportConstraint[]}
 */
export function getViewportConstraints(
    member,
    targetResolution,
    hasDependencyPath,
    mode
) {
    /** @type {import("../data/viewportDomain.js").ViewportConstraint[]} */
    const constraints = [];

    for (const { channel, resolution } of getViewportAxes(
        member,
        targetResolution
    )) {
        if (hasDependencyPath(resolution)) {
            throw new Error(
                `Viewport-derived scale domains form a dependency cycle in view "${member.view.getPathString()}".`
            );
        }

        const scale = resolution.getScale();
        if (!isContinuous(scale.type) || isDiscrete(scale.type)) {
            continue;
        }

        const encoder = member.view.mark.encoders?.[channel];
        if (!encoder) {
            continue;
        }
        const accessor = getViewportAccessor(encoder);
        if (!accessor) {
            continue;
        }

        const secondaryChannel = channel === "x" ? "x2" : "y2";
        const secondaryEncoder = member.view.mark.encoders?.[secondaryChannel];
        const accessor2 = secondaryEncoder
            ? getViewportAccessor(secondaryEncoder)
            : undefined;
        constraints.push({
            channel,
            /** @returns {[number, number]} */
            get domain() {
                const domain = resolution.getDomain();
                return [domain[0], domain.at(-1)];
            },
            ...positionBounds(member.view.mark, channel, accessor, accessor2),
            mode,
        });
    }

    if (constraints.length === 0) {
        const viewPath =
            member.view.getPathString?.() ?? member.view.name ?? "(unknown)";
        throw new Error(
            `Viewport-derived ${targetResolution.channel} domain in view "${viewPath}" requires an independent continuous positional scale.`
        );
    }

    return constraints;
}

/**
 * @param {ScaleResolutionMember} member
 * @param {import("./scaleResolution.js").default} targetResolution
 */
function* getViewportAxes(member, targetResolution) {
    for (const channel of primaryPositionalChannels) {
        const resolution = member.view.getEncodingScaleResolution(channel);
        if (resolution && resolution !== targetResolution) {
            if (member.view.hasMixedScales(channel))
                throw new Error(
                    "Viewport domains cannot combine different endpoint scales on " +
                        channel +
                        "."
                );
            yield { channel, resolution };
        }
    }
}

/**
 * @param {Iterable<ScaleResolutionMember>} members
 * @param {import("./scaleResolution.js").default} targetResolution
 */
export function getViewportDependencies(members, targetResolution) {
    return Iterator.from(members)
        .flatMap((member) => getViewportAxes(member, targetResolution))
        .map(({ resolution }) => resolution);
}

/**
 * @param {Set<ScaleResolutionMember>} members
 * @param {(member: ScaleResolutionMember) => import("../data/viewportDomain.js").ViewportConstraint[]} getConstraints
 */
export function isViewportDataReady(members, getConstraints) {
    for (const member of members) {
        const readout = member.view.getDataReadout();
        if (!readout?.completed) {
            return false;
        }

        /** @type {import("../data/sources/lazy/singleAxisLazySource.js").DataReadinessRequest} */
        const request = {};
        for (const constraint of getConstraints(member)) {
            request[constraint.channel] = Array.from(constraint.domain);
        }
        if (
            !isSubtreeLazyReady(
                member.view,
                request,
                (view) => view === member.view
            )
        ) {
            return false;
        }
    }
    return true;
}

export class ViewportDomainScheduler {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    #timer;

    #waitingForData = false;

    /**
     * @param {object} options
     * @param {() => boolean} options.isReady
     * @param {() => void} options.update
     */
    constructor({ isReady, update }) {
        this.isReady = isReady;
        this.update = update;
    }

    /** @param {boolean} collectorChanged */
    schedule(collectorChanged) {
        if (collectorChanged && this.#waitingForData && this.isReady()) {
            this.#waitingForData = false;
            this.update();
            return;
        }

        clearTimeout(this.#timer);
        this.#waitingForData = false;
        this.#timer = setTimeout(() => {
            this.#timer = undefined;
            if (this.isReady()) {
                this.update();
            } else {
                this.#waitingForData = true;
            }
        }, AUTOSCALE_DEBOUNCE);
    }

    clear() {
        clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#waitingForData = false;
    }
}

/**
 * @param {import("../types/encoder.js").Encoder} encoder
 * @returns {import("../types/encoder.js").Accessor | undefined}
 */
function getViewportAccessor(encoder) {
    return (
        getEncoderDataAccessor(encoder) ??
        getEncoderAccessors(encoder).find(isScaleAccessor)
    );
}
