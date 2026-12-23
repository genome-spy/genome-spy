import { VISIT_SKIP, VISIT_STOP } from "./visit.js";
import {
    isSelectionParameter,
    isVariableParameter,
} from "../paramRuntime/paramUtils.js";
import {
    getChromeOverride,
    isChromeView,
    setChromeOverride,
} from "./viewChrome.js";

export { isChromeView };

/**
 * Selectors identify views and parameters in a way that stays stable when the
 * same template/import is instantiated multiple times. They combine a chain of
 * named import instances (scope) with an explicit view or parameter name so
 * bookmarkable state and visibility toggles do not rely on globally-unique
 * names or runtime-only nodes.
 */

/**
 * @typedef {import("./viewUtilTypes.d.ts").ViewSelector} ViewSelector
 * @typedef {import("./viewUtilTypes.d.ts").ParamSelector} ParamSelector
 * @typedef {{ view: import("./view.js").default, param: import("../spec/parameter.js").Parameter, selector: ParamSelector }} BookmarkableParamEntry
 * @typedef {{ message: string, scope: string[] }} SelectorValidationIssue
 * @typedef {{ name: string | null }} ImportScopeInfo
 * @typedef {"exclude" | "excludeSubtree"} AddressableOverride
 * @typedef {{ skipSubtree?: boolean }} AddressableOptions
 * @typedef {{ skipSubtree?: boolean }} ChromeOptions
 * @typedef {{ view: import("./view.js").default, param: import("../spec/parameter.js").Parameter }} ResolvedParam
 */

export const PARAM_SELECTOR_KEY_PREFIX = "p:";

/** @type {WeakMap<import("./view.js").default, ImportScopeInfo>} */
const importScopes = new WeakMap();

/** @type {WeakMap<import("./view.js").default, AddressableOverride>} */
const addressableOverrides = new WeakMap();

/**
 * Marks a view as the root of an import scope.
 *
 * @param {import("./view.js").default} view
 * @param {string | null} scopeName
 */
export function registerImportInstance(view, scopeName) {
    registerScope(view, scopeName, "Import");
}

/**
 * Marks a view as the root of a named selector scope.
 *
 * Import instances and dynamically inserted views share the same selector scope
 * model, even though imports were the original use case.
 *
 * @param {import("./view.js").default} view
 * @param {string | null} scopeName
 */
export function registerViewScope(view, scopeName) {
    registerScope(view, scopeName, "View");
}

/**
 * @param {import("./view.js").default} view
 * @param {string | null} scopeName
 * @param {string} scopeKind
 */
function registerScope(view, scopeName, scopeKind) {
    if (scopeName !== null && typeof scopeName !== "string") {
        throw new Error(scopeKind + " scope name must be a string or null.");
    }

    importScopes.set(view, { name: scopeName });
}

/**
 * Returns import scope info for a view, if it is an import root.
 *
 * @param {import("./view.js").default} view
 * @returns {ImportScopeInfo | undefined}
 */
export function getImportScopeInfo(view) {
    return importScopes.get(view);
}

/**
 * Marks a view as non-addressable for selector resolution.
 *
 * @param {import("./view.js").default} view
 * @param {AddressableOptions} [options]
 */
export function markViewAsNonAddressable(view, options = {}) {
    const skipSubtree = options.skipSubtree ?? false;
    const behavior = skipSubtree ? "excludeSubtree" : "exclude";
    addressableOverrides.set(view, behavior);
}

/**
 * Marks a view as decorative chrome.
 *
 * @param {import("./view.js").default} view
 * @param {ChromeOptions} [options]
 */
export function markViewAsChrome(view, options = {}) {
    const skipSubtree = options.skipSubtree ?? false;
    const behavior = skipSubtree ? "excludeSubtree" : "exclude";
    setChromeOverride(view, behavior);
}

/**
 * Generated guides are closed to authored child insertion. Chrome alone
 * also covers application containers that can receive new children.
 * @param {import("./view.js").default} view
 */
export function isNonAddressableChrome(view) {
    return (
        getChromeOverride(view) === "excludeSubtree" &&
        addressableOverrides.get(view) === "excludeSubtree"
    );
}

/**
 * Returns whether a view has a chrome view in its layout ancestry.
 *
 * @param {import("./view.js").default} view
 * @returns {boolean}
 */
export function hasChromeAncestor(view) {
    return view.getLayoutAncestors().some(isChromeView);
}

/**
 * Returns the import scope chain for a view, using named import instances.
 *
 * @param {import("./view.js").default} view
 * @returns {string[]}
 */
export function getViewScopeChain(view) {
    const ancestors = view.getDataAncestors();

    /** @type {string[]} */
    const chain = [];

    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const info = importScopes.get(ancestors[i]);
        if (info && typeof info.name === "string") {
            chain.push(info.name);
        }
    }

    return chain;
}

/**
 * Returns a view selector for a view with an explicit name.
 *
 * @param {import("./view.js").default} view
 * @returns {ViewSelector}
 */
export function getViewSelector(view) {
    const explicitName = view.explicitName;
    if (!explicitName) {
        throw new Error("Cannot build a selector for a view without a name.");
    }

    return {
        scope: getViewScopeChain(view),
        view: explicitName,
    };
}

/**
 * Returns a parameter selector for a parameter registered in a view.
 *
 * @param {import("./view.js").default} view
 * @param {string} paramName
 * @returns {ParamSelector}
 */
export function getParamSelector(view, paramName) {
    if (!paramName) {
        throw new Error(
            "Cannot build a selector for a parameter without a name."
        );
    }

    return {
        scope: getViewScopeChain(view),
        param: paramName,
    };
}

/**
 * Returns a stable key for a parameter selector.
 *
 * @param {ParamSelector} selector
 * @returns {string}
 */
export function makeParamSelectorKey(selector) {
    validateParamSelector(selector);
    return (
        PARAM_SELECTOR_KEY_PREFIX +
        JSON.stringify({ scope: selector.scope, param: selector.param })
    );
}

/**
 * Enumerates views that can be addressed by selectors.
 *
 * @param {import("./view.js").default} root
 * @returns {import("./view.js").default[]}
 */
export function getAddressableViews(root) {
    /** @type {import("./view.js").default[]} */
    const views = [];

    visitAddressableViews(root, (view) => {
        views.push(view);
    });

    return views;
}

/**
 * Visits all non-chrome views in the hierarchy.
 *
 * @param {import("./view.js").default} root
 * @param {import("./view.js").Visitor} visitor
 */
export function visitNonChromeViews(root, visitor) {
    root.visit((view) => {
        const behavior = getChromeOverride(view);
        if (behavior === "excludeSubtree") {
            return VISIT_SKIP;
        }

        if (behavior === "exclude") {
            return;
        }

        return visitor(view);
    });
}

/**
 * Returns non-chrome views in the hierarchy.
 *
 * @param {import("./view.js").default} root
 * @returns {import("./view.js").default[]}
 */
export function getNonChromeViews(root) {
    /** @type {import("./view.js").default[]} */
    const views = [];

    visitNonChromeViews(root, (view) => {
        views.push(view);
    });

    return views;
}

/**
 * Visits all addressable views in the hierarchy.
 *
 * @param {import("./view.js").default} root
 * @param {import("./view.js").Visitor} visitor
 */
export function visitAddressableViews(root, visitor) {
    root.visit((view) => {
        const behavior = addressableOverrides.get(view);
        if (behavior === "excludeSubtree") {
            return VISIT_SKIP;
        }

        if (behavior === "exclude") {
            return;
        }

        return visitor(view);
    });
}

/**
 * Resolves a view selector to a unique view within the matching scope.
 *
 * @param {import("./view.js").default} root
 * @param {ViewSelector} selector
 * @param {boolean} [skipAmbiguous]
 * @returns {import("./view.js").default | undefined}
 */
export function resolveViewSelector(root, selector, skipAmbiguous = false) {
    validateViewSelector(selector);

    const scopeRoot = resolveScopeRoot(root, selector.scope, skipAmbiguous);
    if (!scopeRoot) {
        return;
    }

    /** @type {import("./view.js").default[]} */
    const matches = [];

    visitViewsInScope(
        root,
        selector.scope,
        (view) => {
            if (view.explicitName === selector.view) {
                matches.push(view);
            }
        },
        { includeNamedImportRoots: true }
    );

    if (matches.length === 1) {
        return matches[0];
    } else if (matches.length === 0 || skipAmbiguous) {
        return;
    }

    throw new Error(
        'View selector is ambiguous for view "' +
            selector.view +
            '" in scope ' +
            JSON.stringify(selector.scope)
    );
}

/**
 * @param {import("./view.js").default} root
 * @param {readonly import("../types/embedApi.js").ViewVisibilityOverride[]} overrides
 */
export function resolveVisibilityOverrides(root, overrides) {
    /** @type {Map<import("./view.js").default, boolean>} */
    const choices = new Map();
    for (const entry of overrides) {
        if (!entry || typeof entry.visible !== "boolean") continue;
        const view = resolveViewSelector(root, entry, true);
        if (view && !view.visibilityIsExpression)
            choices.set(view, entry.visible);
    }
    return choices;
}

/**
 * Resolves a parameter selector to a unique bookmarkable parameter.
 *
 * @param {import("./view.js").default} root
 * @param {ParamSelector} selector
 * @returns {ResolvedParam | undefined}
 */
export function resolveParamSelector(root, selector) {
    validateParamSelector(selector);

    const scopeRoot = resolveScopeRoot(root, selector.scope);
    if (!scopeRoot) {
        return;
    }

    /** @type {ResolvedParam[]} */
    const matches = [];

    visitViewsInScope(root, selector.scope, (view) => {
        for (const [name, param] of view.paramRuntime.paramConfigs) {
            if (name !== selector.param) {
                continue;
            }

            if (!isBookmarkableParam(param, view)) {
                continue;
            }

            matches.push({ view, param });
        }
    });

    if (matches.length === 1) {
        return matches[0];
    } else if (matches.length === 0) {
        return;
    }

    throw new Error(
        'Param selector is ambiguous for param "' +
            selector.param +
            '" in scope ' +
            JSON.stringify(selector.scope)
    );
}

/**
 * Visits bookmarkable parameters in the view hierarchy.
 *
 * @param {import("./view.js").default} root
 * @param {(entry: BookmarkableParamEntry) => void} visitor
 */
export function visitBookmarkableParams(root, visitor) {
    root.visit((view) => {
        const behavior = addressableOverrides.get(view);
        if (behavior === "excludeSubtree") {
            return VISIT_SKIP;
        }

        if (behavior === "exclude") {
            return;
        }

        for (const [name, param] of view.paramRuntime.paramConfigs) {
            if (!isBookmarkableParam(param, view)) {
                continue;
            }

            visitor({
                view,
                param,
                selector: getParamSelector(view, name),
            });
        }
    });
}

/**
 * Returns bookmarkable parameters in the view hierarchy.
 *
 * @param {import("./view.js").default} root
 * @returns {BookmarkableParamEntry[]}
 */
export function getBookmarkableParams(root) {
    /** @type {BookmarkableParamEntry[]} */
    const entries = [];
    visitBookmarkableParams(root, (entry) => entries.push(entry));
    return entries;
}

/**
 * Validates naming and scoping constraints for addressable views and parameters.
 *
 * @param {import("./view.js").default} root
 * @returns {SelectorValidationIssue[]}
 */
export function validateSelectorConstraints(root) {
    /** @type {SelectorValidationIssue[]} */
    const issues = [];

    for (const scopeRoot of collectScopeRoots(root)) {
        const scope = getScopeChainForRoot(scopeRoot);
        validateParamNamesInScope(root, scope, issues);
        validateImportInstanceNames(root, scope, issues);
    }

    return issues;
}

/**
 * Validates the structural shape of a parameter selector.
 *
 * @param {ParamSelector} selector
 */
function validateParamSelector(selector) {
    if (!selector || !Array.isArray(selector.scope)) {
        throw new Error("Param selector scope must be an array.");
    }

    if (typeof selector.param !== "string" || !selector.param.length) {
        throw new Error("Param selector param must be a non-empty string.");
    }
}

/**
 * Validates the structural shape of a view selector.
 *
 * @param {ViewSelector} selector
 */
function validateViewSelector(selector) {
    if (!selector || !Array.isArray(selector.scope)) {
        throw new Error("View selector scope must be an array.");
    }

    if (typeof selector.view !== "string" || !selector.view.length) {
        throw new Error("View selector view must be a non-empty string.");
    }
}

/**
 * Returns true for parameters that are persisted in bookmarks.
 *
 * @param {import("../spec/parameter.js").Parameter} param
 * @param {import("./view.js").default} view
 * @returns {boolean}
 */
function isBookmarkableParam(param, view) {
    if (param.persist === false) {
        return false;
    }

    if (param.push === "outer") {
        const owner = view.paramRuntime.findRuntimeForParam(param.name);
        // Persist an explicitly declared selection once at its value owner.
        // Legacy controllers pushing into an untyped slot remain bookmarkable.
        if (isSelectionParameter(owner.paramConfigs.get(param.name))) {
            return false;
        }
    }

    if (isSelectionParameter(param)) {
        return true;
    }

    if (isVariableParameter(param)) {
        return Boolean(param.bind);
    }

    return false;
}

/**
 * Collects scope roots for all named import instances and the top-level root.
 *
 * @param {import("./view.js").default} root
 * @returns {import("./view.js").default[]}
 */
function collectScopeRoots(root) {
    /** @type {Set<import("./view.js").default>} */
    const roots = new Set([root]);

    root.visit((view) => {
        const info = importScopes.get(view);
        if (info && typeof info.name === "string") {
            roots.add(view);
        }
    });

    return Array.from(roots);
}

/**
 * Builds the full scope chain for a scope root, including its own name.
 *
 * @param {import("./view.js").default} scopeRoot
 * @returns {string[]}
 */
function getScopeChainForRoot(scopeRoot) {
    return getViewScopeChain(scopeRoot);
}

/**
 * Formats a scope chain for diagnostics.
 *
 * @param {string[]} scope
 * @returns {string}
 */
function formatScope(scope) {
    if (!scope.length) {
        return "import scope (root)";
    }

    return "import scope [" + scope.join(" / ") + "]";
}

/**
 * Checks bookmarkable parameter names for uniqueness within a scope.
 *
 * @param {import("./view.js").default} root
 * @param {string[]} scope
 * @param {SelectorValidationIssue[]} issues
 */
function validateParamNamesInScope(root, scope, issues) {
    /** @type {Map<string, import("./view.js").default[]>} */
    const names = new Map();

    visitViewsInScope(root, scope, (view) => {
        for (const [name, param] of view.paramRuntime.paramConfigs) {
            if (!isBookmarkableParam(param, view)) {
                continue;
            }

            const matches = names.get(name);
            if (matches) {
                matches.push(view);
            } else {
                names.set(name, [view]);
            }
        }
    });

    for (const [name, matches] of names) {
        if (matches.length <= 1) {
            continue;
        }

        const paths = matches.map((view) => view.getPathString()).join(", ");

        issues.push({
            message:
                'Bookmarkable parameter "' +
                name +
                '" is not unique within ' +
                formatScope(scope) +
                ". Found in: " +
                paths +
                ".",
            scope,
        });
    }
}

/**
 * Ensures addressable import instances are uniquely named in a scope.
 *
 * @param {import("./view.js").default} root
 * @param {string[]} scope
 * @param {SelectorValidationIssue[]} issues
 */
function validateImportInstanceNames(root, scope, issues) {
    const importRoots = collectImmediateImportRoots(root, scope);
    if (!importRoots.length) {
        return;
    }

    const addressableRoots = importRoots.filter((view) =>
        hasAddressableFeatures(view)
    );

    if (addressableRoots.length <= 1) {
        return;
    }

    /** @type {Map<string, number>} */
    const counts = new Map();

    for (const view of addressableRoots) {
        const info = importScopes.get(view);
        const name = info ? info.name : undefined;
        if (typeof name !== "string" || !name.length) {
            continue;
        }

        counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    for (const [name, count] of counts) {
        if (count > 1) {
            issues.push({
                message:
                    'Import instance name "' +
                    name +
                    '" is used multiple times for addressable instances in ' +
                    formatScope(scope) +
                    ".",
                scope,
            });
        }
    }
}

/**
 * Collects direct import roots under a scope root.
 *
 * @param {import("./view.js").default} root
 * @param {string[]} scope
 * @returns {import("./view.js").default[]}
 */
function collectImmediateImportRoots(root, scope) {
    /** @type {import("./view.js").default[]} */
    const roots = [];

    visitViewsInScope(
        root,
        scope,
        (view) => {
            const chain = getViewScopeChain(view);
            if (chain.length !== scope.length + 1) {
                return;
            }

            const info = importScopes.get(view);
            if (!info || typeof info.name !== "string") {
                return;
            }

            roots.push(view);
        },
        { includeNamedImportRoots: true }
    );

    return roots;
}

/**
 * Detects whether a subtree exposes bookmarkable parameters.
 *
 * @param {import("./view.js").default} root
 * @returns {boolean}
 */
function hasAddressableFeatures(root) {
    let found = false;

    root.visit((view) => {
        const behavior = addressableOverrides.get(view);
        if (behavior === "excludeSubtree") {
            return VISIT_SKIP;
        }

        if (behavior !== "exclude") {
            for (const param of view.paramRuntime.paramConfigs.values()) {
                if (isBookmarkableParam(param, view)) {
                    found = true;
                    return VISIT_STOP;
                }
            }
        }
    });

    return found;
}

/**
 * Resolves a scope chain to its scope root.
 *
 * @param {import("./view.js").default} root
 * @param {string[]} scope
 * @param {boolean} [skipAmbiguous]
 * @returns {import("./view.js").default | undefined}
 */
function resolveScopeRoot(root, scope, skipAmbiguous = false) {
    /** @type {import("./view.js").default} */
    let current = root;

    /** @type {string[]} */
    const parentScope = [];

    for (const name of scope) {
        if (typeof name !== "string" || !name.length) {
            throw new Error("Scope names must be non-empty strings.");
        }

        /** @type {import("./view.js").default | undefined} */
        let match;
        let hasDuplicate = false;

        visitViewsInScope(
            root,
            parentScope,
            (view) => {
                const info = importScopes.get(view);
                if (!info || info.name !== name) {
                    return;
                }

                const chain = getViewScopeChain(view);
                if (chain.length !== parentScope.length + 1) {
                    return;
                }

                if (match) {
                    hasDuplicate = true;
                    return VISIT_STOP;
                }
                match = view;
            },
            { includeNamedImportRoots: true }
        );

        if (hasDuplicate) {
            if (skipAmbiguous) return;
            throw new Error(
                'Multiple import instances named "' + name + '" in scope.'
            );
        }

        if (match) {
            current = match;
            parentScope.push(name);
        } else {
            return;
        }
    }

    return current;
}

/**
 * Visits addressable views within a scope derived from data ancestry.
 *
 * @param {import("./view.js").default} root
 * @param {string[]} scope
 * @param {import("./view.js").Visitor} visitor
 * @param {{ includeNamedImportRoots?: boolean }} [options]
 */
function visitViewsInScope(root, scope, visitor, options = {}) {
    const includeNamedImportRoots = options.includeNamedImportRoots ?? false;

    root.visit((view) => {
        const info = importScopes.get(view);
        const behavior = addressableOverrides.get(view);
        if (behavior === "excludeSubtree") {
            return VISIT_SKIP;
        }

        if (behavior === "exclude") {
            return;
        }

        if (!isViewInScope(view, scope, info, includeNamedImportRoots)) {
            return;
        }

        return visitor(view);
    });
}

/**
 * @param {import("./view.js").default} view
 * @param {string[]} scope
 * @param {ImportScopeInfo | undefined} scopeInfo
 * @param {boolean} includeNamedImportRoots
 * @returns {boolean}
 */
function isViewInScope(view, scope, scopeInfo, includeNamedImportRoots) {
    const chain = getViewScopeChain(view);

    if (scopesEqual(chain, scope)) {
        return true;
    }

    if (
        !includeNamedImportRoots ||
        !scopeInfo ||
        typeof scopeInfo.name !== "string"
    ) {
        return false;
    }

    if (chain.length !== scope.length + 1) {
        return false;
    }

    return isScopePrefix(scope, chain);
}

/**
 * @param {string[]} a
 * @param {string[]} b
 * @returns {boolean}
 */
function scopesEqual(a, b) {
    if (a.length !== b.length) {
        return false;
    }

    return isScopePrefix(a, b);
}

/**
 * @param {string[]} prefix
 * @param {string[]} scope
 * @returns {boolean}
 */
function isScopePrefix(prefix, scope) {
    if (prefix.length > scope.length) {
        return false;
    }

    for (let i = 0; i < prefix.length; i++) {
        if (prefix[i] !== scope[i]) {
            return false;
        }
    }

    return true;
}
