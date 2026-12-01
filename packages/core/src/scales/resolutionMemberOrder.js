/**
 * @param {{ view: { getPathString(): string }, channel?: string }} member
 */
function memberKey(member) {
    const path = member.view.getPathString();
    const channel = member.channel ?? "";
    return path + "|" + channel;
}

/**
 * Order resolution members by view path and channel, preserving registration
 * order for equal keys.
 *
 * @template {{ view: { getPathString(): string }, channel?: string }} T
 * @param {Set<T> | Iterable<T>} members
 * @returns {T[]}
 */
export function orderResolutionMembers(members) {
    return Array.from(members, (member) => ({ member, key: memberKey(member) }))
        .sort((a, b) => a.key.localeCompare(b.key))
        .map(({ member }) => member);
}
