/** @typedef {string | number | boolean} Scalar */
/** @typedef {Map<number, boolean>} Memberships */
/** @typedef {import("../../../core/src/spec/transform.js").SetIntersectionParams} SetIntersectionParams */

/** @param {SetIntersectionParams} params */
export function validateSetIntersection(params) {
    if (Array.isArray(params.element) && !params.element.length) {
        throw new Error('"element" must contain at least one field.');
    }
    if (params.membership === "") {
        throw new Error('"membership" must name a non-empty field.');
    }
}

/**
 * @param {unknown} value
 * @param {string} role
 * @returns {asserts value is Scalar}
 */
function assertScalar(value, role) {
    if (
        typeof value !== "string" &&
        typeof value !== "boolean" &&
        !(typeof value === "number" && Number.isFinite(value))
    ) {
        throw new Error(
            `The ${role} field must contain finite scalar values. Received: ${String(value)}`
        );
    }
}

/** @param {unknown} value */
function normalizeMembership(value) {
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;
    throw new Error(
        `The membership field must contain true, false, 1, or 0. Received: ${String(value)}`
    );
}

/**
 * Records exact membership profiles in encounter order. Accessors may read
 * ordinary data objects or the columns at a physical position.
 * @template Input
 */
export default class SetIntersections {
    /** @type {readonly ((input: Input) => unknown)[]} */
    #elementAccessors;

    /** @type {(input: Input) => unknown} */
    #setAccessor;

    /** @type {((input: Input) => unknown) | undefined} */
    #membershipAccessor;

    /** @type {Map<Scalar, any>} */
    #elementRoot;

    /** @type {Memberships[]} */
    #elements;

    /** @type {Map<Scalar, number>} */
    #setIndexes;

    /** @type {Scalar[]} */
    #sets;

    /**
     * @param {readonly ((input: Input) => unknown)[]} elementAccessors
     * @param {(input: Input) => unknown} setAccessor
     * @param {(input: Input) => unknown} [membershipAccessor]
     */
    constructor(elementAccessors, setAccessor, membershipAccessor) {
        this.#elementAccessors = elementAccessors;
        this.#setAccessor = setAccessor;
        this.#membershipAccessor = membershipAccessor;
        this.reset();
    }

    reset() {
        this.#elementRoot = new Map();
        this.#elements = [];
        this.#setIndexes = new Map();
        this.#sets = [];
    }

    get size() {
        return this.#elements.length;
    }

    /** @param {Input} input */
    #getMemberships(input) {
        let node = this.#elementRoot;
        const lastIndex = this.#elementAccessors.length - 1;

        // Only compound keys need intermediate maps.
        for (let i = 0; i < lastIndex; i++) {
            const value = this.#elementAccessors[i](input);
            assertScalar(value, "element");
            let child = node.get(value);
            if (!child) node.set(value, (child = new Map()));
            node = child;
        }

        const last = this.#elementAccessors[lastIndex](input);
        assertScalar(last, "element");
        let memberships = /** @type {Memberships | undefined} */ (
            node.get(last)
        );
        if (!memberships) {
            memberships = new Map();
            node.set(last, memberships);
            this.#elements.push(memberships);
        }
        return memberships;
    }

    /** @param {Input} input */
    add(input) {
        const set = this.#setAccessor(input);
        assertScalar(set, "set");
        let setIndex = this.#setIndexes.get(set);
        if (setIndex === undefined) {
            setIndex = this.#sets.length;
            this.#setIndexes.set(set, setIndex);
            this.#sets.push(set);
        }

        const membership = this.#membershipAccessor
            ? normalizeMembership(this.#membershipAccessor(input))
            : true;
        const memberships = this.#getMemberships(input);
        if (
            memberships.has(setIndex) &&
            memberships.get(setIndex) !== membership
        ) {
            throw new Error(
                "Conflicting membership values for the same element and set."
            );
        }
        memberships.set(setIndex, membership);
    }

    result() {
        const sets = this.#sets;
        /**
         * @type {Map<string, {
         *   profileKey: string,
         *   profileSize: number,
         *   profileDegree: number,
         *   memberships: boolean[]
         * }>}
         */
        const profiles = new Map();
        for (const element of this.#elements) {
            const memberships = sets.map(
                (_, index) => element.get(index) === true
            );
            const profileKey = memberships
                .map((membership) => (membership ? "1" : "0"))
                .join("");
            const existing = profiles.get(profileKey);
            if (existing) {
                existing.profileSize++;
            } else {
                profiles.set(profileKey, {
                    profileKey,
                    profileSize: 1,
                    profileDegree: memberships.filter(Boolean).length,
                    memberships,
                });
            }
        }
        return { sets, profiles };
    }
}
