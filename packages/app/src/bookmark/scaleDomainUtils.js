/**
 * @param {import("@genome-spy/core/scales/scaleResolution.js").default} scaleResolution
 * @returns {boolean}
 */
export function shouldSerializeScaleDomain(scaleResolution) {
    if (scaleResolution.navigationPersistence?.rank) return false;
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
 * Choose the earliest eligible scale in reference order before issuing commands.
 * @param {Map<string,import("@genome-spy/core/scales/scaleResolution.js").default>} named
 * @param {Record<string,any>} saved */
export async function restoreScaleDomains(named, saved) {
    /** @type {Map<import("@genome-spy/core/scales/scaleResolution.js").default,{scale:import("@genome-spy/core/scales/scaleResolution.js").default,domain:any}>} */
    const commands = new Map();
    for (const [name, domain] of Object.entries(saved)) {
        const scale = named.get(name);
        if (!scale) {
            console.warn("Cannot restore scale domain. Unknown name: " + name);
            continue;
        }
        const key = scale.navigationPersistence?.referenceScale ?? scale;
        const previous = commands.get(key);
        if (
            !previous ||
            (scale.navigationPersistence?.rank ?? 0) <
                (previous.scale.navigationPersistence?.rank ?? 0)
        )
            commands.set(key, { scale, domain });
    }
    await Promise.all(
        commands
            .values()
            .map(({ scale, domain }) =>
                scale.navigationPersistence
                    ? scale.restoreMappedDomain(domain)
                    : scale.zoomTo(domain)
            )
    );
}
