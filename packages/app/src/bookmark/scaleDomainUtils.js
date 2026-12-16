/**
 * @param {import("@genome-spy/core/scales/scaleResolution.js").default} scaleResolution
 * @returns {boolean}
 */
export function shouldSerializeScaleDomain(scaleResolution) {
    if (scaleResolution.navigationPersistence?.followerOf) return false;
    const type = scaleResolution.getResolvedScaleType();
    if (type === "band" || type === "point") return false;
    const linkedDomainInfo = scaleResolution.getLinkedSelectionDomainInfo?.();
    return !linkedDomainInfo?.persist;
}

/**
 * @param {{ getNamedScaleResolutions: () => Map<string, import("@genome-spy/core/scales/scaleResolution.js").default> }} genomeSpy
 * @param {(scaleResolution: import("@genome-spy/core/scales/scaleResolution.js").default) => boolean} predicate
 * @returns {Record<string, any>}
 */
export function collectScaleDomains(genomeSpy, predicate) {
    /** @type {Record<string, any>} */
    const scaleDomains = {};

    for (const [name, scaleResolution] of genomeSpy
        .getNamedScaleResolutions()
        .entries()) {
        if (
            predicate(scaleResolution) &&
            shouldSerializeScaleDomain(scaleResolution)
        ) {
            scaleDomains[name] =
                scaleResolution.navigationPersistence?.getTargetDomain() ??
                scaleResolution.getComplexDomain();
        }
    }

    return scaleDomains;
}

/** Older bookmarks may contain several positions for one component.
 * Prefer the reference, falling back to the first saved follower.
 * @param {Map<string,import("@genome-spy/core/scales/scaleResolution.js").default>} named
 * @param {Record<string,any>} saved */
export async function restoreScaleDomains(named, saved) {
    /** @type {Map<import("@genome-spy/core/scales/scaleResolution.js").default, () => Promise<void>>} */
    const commands = new Map();
    for (const [name, domain] of Object.entries(saved)) {
        const scale = named.get(name);
        if (!scale) {
            console.warn("Cannot restore scale domain. Unknown name: " + name);
            continue;
        }
        const reference = scale.navigationPersistence?.followerOf ?? scale;
        if (reference !== scale && commands.has(reference)) continue;
        commands.set(reference, () =>
            scale.navigationPersistence
                ? scale.navigationPersistence.restore(domain)
                : scale.zoomTo(domain)
        );
    }
    await Promise.all(commands.values().map((restore) => restore()));
}
