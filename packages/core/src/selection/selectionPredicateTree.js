import {
    isGradientSelectionChannel,
    isSelectionActive,
} from "./selectionState.js";
import { validateParameterName } from "../paramRuntime/parameterName.js";
import { UNIQUE_ID_KEY } from "../data/columnar/kernels/identifierAllocator.js";
import { field } from "../utils/field.js";
import {
    resolveCategoryInput,
    testCategorySelection,
} from "./categorySelection.js";

/**
 * @typedef {{param: string, empty: boolean, project?: import("../spec/channel.js").ParameterPredicate["project"]}} SelectionLeaf
 * @typedef {{selectionActive: string}} SelectionActivity
 * @typedef {SelectionLeaf | SelectionActivity | {all: readonly SelectionPredicateTree[]} | {any: readonly SelectionPredicateTree[]} | {not: SelectionPredicateTree}} SelectionPredicateTree
 * @typedef {{component: string, input: string, field: string, fieldTarget?: {field: string}, location?: import("../types/embedApi.js").SpecLocation, secondaryInput?: string, secondaryField?: string, hitTest?: "intersects" | "encloses" | "endpoints"}} SelectionProjection
 * @typedef {{param: string, type: "single" | "multi" | "interval" | "categories", empty: boolean, projections?: SelectionProjection[]} | {selectionActive: {param: string, type: "single" | "multi" | "interval" | "categories", components: string[]}} | {all: readonly ResolvedSelectionPredicate[]} | {any: readonly ResolvedSelectionPredicate[]} | {not: ResolvedSelectionPredicate}} ResolvedSelectionPredicate
 * @typedef {{type: "single" | "multi" | "interval" | "categories", components: {component: string, type?: import("../spec/channel.js").Type}[], source?: import("../view/view.js").default}} SelectionCapability
 */

/**
 * @param {import("../spec/channel.js").ParameterPredicate | import("../spec/channel.js").TestPredicate} condition
 * @param {Record<string, import("../spec/channel.js").SelectionPredicateDefinition>} predicates
 */
export function expandNamedPredicateCondition(condition, predicates) {
    if (!("test" in condition) || !("ref" in condition.test)) {
        return condition;
    }
    const name = condition.test.ref;
    if (!Object.hasOwn(predicates, name)) {
        throw new Error(`Unknown predicate "${name}" in unit view.`);
    }
    return { ...condition, test: predicates[name] };
}

/**
 * Normalizes direct and structured selection conditions.
 *
 * @param {import("../spec/channel.js").ParameterPredicate | import("../spec/channel.js").TestPredicate} condition
 * @returns {SelectionPredicateTree | undefined}
 */
export function normalizeSelectionPredicate(condition) {
    if (!("param" in condition) && !("test" in condition)) {
        return undefined;
    }
    return normalizeSelectionPredicateTree(condition);
}

/**
 * Returns the names referenced by a normalized selection predicate.
 *
 * @param {import("../types/encoder.js").Predicate | undefined} predicate
 * @returns {string[]}
 */
export function getSelectionPredicateParams(predicate) {
    return predicate?.selection
        ? getSelectionPredicateTreeParams(predicate.selection)
        : [];
}

/**
 * Parses the public predicate grammar and lowers the flat-union shorthand into
 * membership and activity atoms. The resulting tree has no use-site bindings.
 *
 * @param {import("../spec/channel.js").ParameterPredicate | import("../spec/channel.js").TestPredicate} condition
 * @returns {SelectionPredicateTree}
 */
export function normalizeSelectionPredicateTree(condition) {
    const operand =
        "test" in condition
            ? condition.test
            : {
                  param: condition.param,
                  ...(condition.empty !== undefined
                      ? { empty: condition.empty }
                      : {}),
                  ...(condition.project !== undefined
                      ? { project: condition.project }
                      : {}),
              };

    /** @param {unknown} value @returns {SelectionPredicateTree} */
    const parse = (value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("Selection predicate must be an object.");
        }
        const node = /** @type {Record<string, any>} */ (value);
        const operators = ["param", "and", "or", "not"].filter(
            (key) => key in node
        );
        if (operators.length !== 1) {
            throw new Error(
                "Selection predicate must have exactly one operator."
            );
        }
        const operator = operators[0];
        if (operator === "param") {
            if (typeof node.param === "string") {
                const { project } = node;
                if (
                    Object.keys(node).some(
                        (key) => !["param", "empty", "project"].includes(key)
                    ) ||
                    typeof (node.empty ?? true) !== "boolean" ||
                    ("project" in node &&
                        project !== "source" &&
                        (!project ||
                            typeof project !== "object" ||
                            Array.isArray(project)))
                ) {
                    throw new Error("Invalid selection parameter predicate.");
                }
                return {
                    param: validateParameterName(node.param),
                    empty: node.empty ?? true,
                    ...(project
                        ? {
                              project:
                                  project === "source"
                                      ? project
                                      : { ...project },
                          }
                        : {}),
                };
            }
            if (
                !node.param ||
                typeof node.param !== "object" ||
                Object.keys(node.param).length !== 1 ||
                !Array.isArray(node.param.or) ||
                Object.keys(node).some(
                    (key) => !["param", "empty"].includes(key)
                ) ||
                typeof (node.empty ?? true) !== "boolean"
            ) {
                throw new Error("Invalid flat selection union.");
            }
            if (node.param.or.length === 0) {
                throw new Error(
                    'Selection test "or" must be a nonempty array.'
                );
            }
            const names = Array.from(
                new Set(node.param.or.map(validateParameterName))
            );
            const activities = names.map((selectionActive) => ({
                selectionActive,
            }));
            const members = names.map((param, index) => ({
                all: [{ param, empty: true }, activities[index]],
            }));
            return {
                any:
                    node.empty === false
                        ? members
                        : [...members, { not: { any: activities } }],
            };
        }
        if (Object.keys(node).length !== 1) {
            throw new Error("Selection predicate operators cannot be mixed.");
        }
        if (operator === "not") {
            return { not: parse(node.not) };
        }
        const operands = node[operator];
        if (!Array.isArray(operands) || operands.length === 0) {
            throw new Error(
                `Selection test "${operator}" must be a nonempty array.`
            );
        }
        const children = operands.map(parse);
        return operator === "and" ? { all: children } : { any: children };
    };

    return parse(operand);
}

/**
 * Walks membership and activity predicates in authored order.
 * @param {SelectionPredicateTree | ResolvedSelectionPredicate} tree
 * @param {boolean} [positive] When supplied, track polarity through negation.
 * @returns {Generator<Extract<SelectionPredicateTree | ResolvedSelectionPredicate, {param: string} | {selectionActive: unknown}>>}
 */
export function* selectionPredicateLeaves(tree, positive) {
    if ("not" in tree) {
        yield* selectionPredicateLeaves(
            tree.not,
            positive === undefined ? undefined : !positive
        );
    } else if ("all" in tree || "any" in tree) {
        for (const child of "all" in tree ? tree.all : tree.any) {
            yield* selectionPredicateLeaves(child, positive);
        }
    } else if (positive !== false) {
        yield tree;
    }
}

/** @param {SelectionPredicateTree | ResolvedSelectionPredicate} tree @returns {string[]} */
export function getSelectionPredicateTreeParams(tree) {
    const names = new Set();
    for (const node of selectionPredicateLeaves(tree)) {
        if ("param" in node) {
            names.add(node.param);
        } else {
            const { selectionActive } = node;
            names.add(
                typeof selectionActive === "string"
                    ? selectionActive
                    : selectionActive.param
            );
        }
    }
    return Array.from(names);
}

/** @param {SelectionPredicateTree | ResolvedSelectionPredicate} node */
export function isGradientIntervalPredicate(node) {
    return (
        "type" in node &&
        node.type === "interval" &&
        node.projections.some(({ component }) =>
            isGradientSelectionChannel(component)
        )
    );
}

/**
 * The scalar fraction admits each active record or positional match. The
 * object form also requires the enclosing appearance condition to match.
 *
 * @param {readonly ResolvedSelectionPredicate[]} roots
 * @param {boolean} [matchAppearance] Require the full appearance condition.
 * @returns {ResolvedSelectionPredicate[]}
 */
export function collectSamplingSelections(roots, matchAppearance = false) {
    if (matchAppearance) {
        return roots.flatMap((root) => {
            const matches = collectSamplingMatches(
                selectionPredicateLeaves(root, true)
            );
            if (!matches.length || "type" in root) return matches;

            // An empty selection can match an appearance condition. Require
            // real membership in a positive branch before admitting extra rows.
            return [{ all: [root, { any: matches }] }];
        });
    }

    return collectSamplingMatches(
        roots.values().flatMap((root) => selectionPredicateLeaves(root))
    );
}

/**
 * @param {Iterable<ResolvedSelectionPredicate | SelectionPredicateTree>} predicates
 * @returns {ResolvedSelectionPredicate[]}
 */
function collectSamplingMatches(predicates) {
    const leaves = new Map();
    for (const node of predicates) {
        if (
            "type" in node &&
            node.type !== "categories" &&
            !isGradientIntervalPredicate(node)
        ) {
            const leaf = { ...node, empty: false };
            leaves.set(JSON.stringify(leaf), leaf);
        }
    }
    return Array.from(leaves.values());
}

/** @param {SelectionPredicateTree} tree @returns {boolean} */
export function selectionPredicateMatchesWhenEmpty(tree) {
    if ("param" in tree) {
        return tree.empty;
    }
    if ("selectionActive" in tree) {
        return false;
    }
    if ("not" in tree) {
        return !selectionPredicateMatchesWhenEmpty(tree.not);
    }
    const children = "all" in tree ? tree.all : tree.any;
    return "all" in tree
        ? children.every(selectionPredicateMatchesWhenEmpty)
        : children.some(selectionPredicateMatchesWhenEmpty);
}

/**
 * Binds selection components and mark inputs once after the view hierarchy and
 * its scale resolutions exist. Each occurrence retains its own projection.
 *
 * @param {SelectionPredicateTree} tree
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {{findValue: (name: string) => any, findSelectionCapability?: (name: string) => SelectionCapability | undefined, getSpecLocation?: import("../paramRuntime/viewParamRuntime.js").default["getSpecLocation"]}} runtime
 * @param {"intersects" | "encloses" | "endpoints"} hitTestMode
 * @param {(channel: "x" | "x2" | "y" | "y2") => import("../spec/channel.js").Type | undefined} [getType]
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../types/encoder.js").VegaScale} [getScale]
 * @returns {ResolvedSelectionPredicate}
 */
export function resolveSelectionPredicateTree(
    tree,
    encoding,
    runtime,
    hitTestMode,
    getType,
    getScale
) {
    /** @param {string} name @returns {SelectionCapability} */
    const capability = (name) => {
        const registered = runtime.findSelectionCapability?.(name);
        if (registered) return registered;
        const value = runtime.findValue(name);
        if (
            !value ||
            !["single", "multi", "interval", "categories"].includes(value.type)
        ) {
            throw new Error(`Selection parameter "${name}" was not found.`);
        }
        return {
            type: /** @type {"single" | "multi" | "interval" | "categories"} */ (
                value.type
            ),
            components:
                value.type === "categories"
                    ? [{ component: value.component }]
                    : value.type === "interval"
                      ? Object.keys(
                            /** @type {object} */ (value.intervals)
                        ).map((component) => ({ component }))
                      : [],
        };
    };

    const definitions = /** @type {Record<string, any>} */ (encoding);

    /** @param {string} input */
    const fieldForInput = (input) => {
        const definition = definitions[input];
        if (definition && "field" in definition) {
            return definition.field;
        }
        if (definition && "condition" in definition) {
            const conditions = Array.isArray(definition.condition)
                ? definition.condition
                : [definition.condition];
            return conditions.find(
                (/** @type {any} */ candidate) => "field" in candidate
            )?.field;
        }
        return undefined;
    };

    /**
     * @param {string} name
     * @param {string} component
     * @param {{field: string}} target
     * @returns {SelectionProjection}
     */
    const resolveFieldTarget = (name, component, target) => {
        if (
            !target ||
            typeof target !== "object" ||
            Object.keys(target).length !== 1 ||
            typeof target.field !== "string" ||
            !target.field.trim()
        ) {
            throw new Error(
                `Selection "${name}" project target for "${component}" must be a channel or a field object.`
            );
        }
        return {
            component,
            input: component,
            field: target.field,
            fieldTarget: target,
            location: runtime.getSpecLocation?.(target, ["field"]),
        };
    };

    /** @param {SelectionPredicateTree} node @returns {ResolvedSelectionPredicate} */
    const resolve = (node) => {
        if ("all" in node) {
            return { all: node.all.map(resolve) };
        }
        if ("any" in node) {
            return { any: node.any.map(resolve) };
        }
        if ("not" in node) {
            return { not: resolve(node.not) };
        }
        const name = "param" in node ? node.param : node.selectionActive;
        const declared = capability(name);
        if ("selectionActive" in node) {
            return {
                selectionActive: {
                    param: name,
                    type: declared.type,
                    components: declared.components.map(
                        ({ component }) => component
                    ),
                },
            };
        }
        let { project } = node;
        if (project === "source") {
            const { source } = declared;
            if (
                declared.type !== "interval" ||
                !source ||
                !("mark" in source.spec)
            ) {
                throw new Error(
                    `Selection "${name}" needs one unit view declaring an interval brush for project: "source".`
                );
            }
            const sourceEncoding = source.getEncoding();
            project = Object.fromEntries(
                declared.components.map(({ component }) => {
                    const definition =
                        component === "x" || component === "y"
                            ? sourceEncoding[component]
                            : undefined;
                    if (
                        !definition ||
                        !("field" in definition) ||
                        "condition" in definition
                    ) {
                        throw new Error(
                            `Selection "${name}" project: "source" requires an unconditional positional field for "${component}".`
                        );
                    }
                    return [component, { field: definition.field }];
                })
            );
        }
        if (declared.type === "categories") {
            const component = declared.components[0].component;
            if (
                project &&
                (Object.keys(project).length !== 1 || !(component in project))
            ) {
                throw new Error(
                    `Selection "${name}" project must cover its declared component: ${component}.`
                );
            }
            const target = project
                ? /** @type {Record<string, import("../spec/parameter.js").CategorySelectionChannel | {field: string}>} */ (
                      project
                  )[component]
                : component;
            return {
                param: name,
                type: "categories",
                empty: node.empty,
                projections: [
                    typeof target === "string"
                        ? {
                              component,
                              ...resolveCategoryInput(
                                  encoding,
                                  /** @type {import("../spec/parameter.js").CategorySelectionChannel} */ (
                                      target
                                  ),
                                  getScale
                              ),
                          }
                        : resolveFieldTarget(name, component, target),
                ],
            };
        }
        if (project && declared.type !== "interval") {
            throw new Error(
                `Selection "${name}" is not an interval selection; project is invalid.`
            );
        }
        if (declared.type !== "interval") {
            return { param: name, type: declared.type, empty: node.empty };
        }
        const components = declared.components.map(
            ({ component }) => component
        );
        if (
            project &&
            (Object.keys(project).length !== components.length ||
                components.some((component) => !(component in project)))
        ) {
            throw new Error(
                `Selection "${name}" project must cover its declared components: ${components.join(", ")}.`
            );
        }
        const projections = declared.components.map(({ component, type }) => {
            const target =
                /** @type {Record<string, string | {field: string}>} */ (
                    project
                )?.[component];
            if (project && typeof target !== "string") {
                const projection = resolveFieldTarget(name, component, target);
                if (
                    type !== "quantitative" ||
                    !["x", "y"].includes(component)
                ) {
                    throw new Error(
                        `Selection "${name}" field targets require quantitative positional intervals.`
                    );
                }
                return projection;
            }
            const input = typeof target === "string" ? target : component;
            if (isGradientSelectionChannel(component)) {
                const candidates =
                    input === "color" ? ["color", "fill", "stroke"] : [input];
                const gradientInput = candidates.find(
                    (input) =>
                        definitions[input] &&
                        "field" in definitions[input] &&
                        !("condition" in definitions[input])
                );
                const definition = definitions[gradientInput];
                if (
                    !gradientInput ||
                    !isGradientSelectionChannel(input) ||
                    definition.type !== "quantitative"
                )
                    throw new Error(
                        `Selection "${name}" requires an unconditional quantitative input for "${input}".`
                    );
                return {
                    component,
                    input: gradientInput,
                    field: definition.field,
                };
            }
            if (![component, component + "2"].includes(input)) {
                throw new Error(
                    `Selection "${name}" has unsupported component "${component}".`
                );
            }
            const definition = definitions[input];
            if (project && (!definition || !("field" in definition))) {
                throw new Error(
                    `Selection "${name}" project target "${input}" must be an unconditional field encoding.`
                );
            }
            const inputField = fieldForInput(input);
            if (!inputField) {
                throw new Error(
                    `Selection "${name}" has no field for "${input}".`
                );
            }
            if (project) {
                const inputType =
                    getType?.(/** @type {"x" | "x2" | "y" | "y2"} */ (input)) ??
                    ("type" in definition ? definition.type : undefined) ??
                    ("type" in definitions[component]
                        ? definitions[component].type
                        : undefined);
                if (
                    !["quantitative", "index", "locus"].includes(type) ||
                    inputType !== type
                ) {
                    throw new Error(
                        `Selection "${name}" project target "${input}" must have matching quantitative, index, or locus type (${type} vs ${inputType}).`
                    );
                }
            }
            const secondaryInput = component + "2";
            if (
                !project &&
                getScale &&
                (component === "x" || component === "y") &&
                definitions[secondaryInput] &&
                !("value" in definitions[secondaryInput]) &&
                getScale(component) !==
                    getScale(component === "x" ? "x2" : "y2")
            ) {
                throw new Error(
                    `Selection "${name}" requires an explicit project target for different endpoint scales on ${component}.`
                );
            }
            const secondaryField = project
                ? undefined
                : fieldForInput(secondaryInput);
            // Band coverage may synthesize a second endpoint from the same
            // field; selection membership is still point-like in data space.
            return {
                component,
                input,
                field: inputField,
                ...(secondaryField && secondaryField !== inputField
                    ? { secondaryInput, secondaryField, hitTest: hitTestMode }
                    : {}),
            };
        });
        return {
            param: name,
            type: "interval",
            empty: node.empty,
            projections,
        };
    };

    return resolve(tree);
}

/** @param {any} value */
function position(value) {
    return value == null || value === "" ? NaN : value;
}

/**
 * Compiles a resolved tree for host encoders, Canvas2D, and SVG export.
 *
 * @param {ResolvedSelectionPredicate} tree
 * @param {(name: string) => import("../types/selectionTypes.js").Selection} getSelection
 * @returns {(datum: import("../data/dataReadout.js").Datum) => boolean}
 */
export function compileSelectionPredicateTree(tree, getSelection) {
    if ("all" in tree || "any" in tree) {
        const children = ("all" in tree ? tree.all : tree.any).map((child) =>
            compileSelectionPredicateTree(child, getSelection)
        );
        return "all" in tree
            ? (datum) => children.every((child) => child(datum))
            : (datum) => children.some((child) => child(datum));
    }
    if ("not" in tree) {
        const child = compileSelectionPredicateTree(tree.not, getSelection);
        return (datum) => !child(datum);
    }
    if ("selectionActive" in tree) {
        const { param, components } = tree.selectionActive;
        return () =>
            isSelectionPredicateActive(getSelection(param), components);
    }
    const { param, type, empty } = tree;
    if (type === "categories") {
        const { field: input, location } = tree.projections[0];
        const read = field(input, undefined, location);
        return (datum) =>
            testCategorySelection(
                /** @type {import("../types/selectionTypes.js").CategoryPointSelection} */ (
                    getSelection(param)
                ),
                read(datum),
                empty
            );
    }
    if (type === "single") {
        return (datum) => {
            const selection =
                /** @type {import("../types/selectionTypes.js").SinglePointSelection} */ (
                    getSelection(param)
                );
            return selection.uniqueId == null
                ? empty
                : selection.uniqueId === datum[UNIQUE_ID_KEY];
        };
    }
    if (type === "multi") {
        return (datum) => {
            const selection =
                /** @type {import("../types/selectionTypes.js").MultiPointSelection} */ (
                    getSelection(param)
                );
            return selection.data.size === 0
                ? empty
                : selection.data.has(datum[UNIQUE_ID_KEY]);
        };
    }
    const inputs = tree.projections.map((projection) => ({
        ...projection,
        read: field(projection.field, undefined, projection.location),
        readSecondary: projection.secondaryField
            ? field(projection.secondaryField)
            : undefined,
    }));
    const components = inputs.map(({ component }) => component);
    return (datum) => {
        const selection =
            /** @type {import("../types/selectionTypes.js").IntervalSelection} */ (
                getSelection(param)
            );
        if (!isSelectionPredicateActive(selection, components)) {
            return empty;
        }
        for (const input of inputs) {
            const interval = /** @type {Record<string, number[]>} */ (
                selection.intervals
            )[input.component];
            const first = position(input.read(datum));
            const second = input.readSecondary
                ? position(input.readSecondary(datum))
                : undefined;
            if (
                (input.fieldTarget ||
                    isGradientSelectionChannel(input.component)) &&
                !Number.isFinite(first)
            )
                return false;
            const [lo, hi] = interval;
            if (lo === hi) return false;

            const matches =
                second === undefined
                    ? lo <= first && first < hi
                    : input.hitTest === "endpoints"
                      ? (lo <= first && first < hi) ||
                        (lo <= second && second < hi)
                      : input.hitTest === "encloses"
                        ? lo <= Math.min(first, second) &&
                          Math.max(first, second) <= hi
                        : lo < Math.max(first, second) &&
                          Math.min(first, second) < hi;
            if (!matches) {
                return false;
            }
        }
        return true;
    };
}

/**
 * @param {import("../types/selectionTypes.js").Selection} selection
 * @param {readonly string[]} [components]
 */
export function isSelectionPredicateActive(selection, components) {
    if (selection.type === "interval") {
        const intervals = /** @type {Record<string, number[] | null>} */ (
            selection.intervals
        );
        const selected = components ?? Object.keys(intervals);
        return selected.length > 0 && selected.every((key) => !!intervals[key]);
    }
    return isSelectionActive(selection);
}
