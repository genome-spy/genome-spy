/** @typedef {import("ajv").AnySchemaObject} Schema */
/** @typedef {import("ajv").ErrorObject} SchemaError */
/** @typedef {{pointer: string, message: string}} SchemaDiagnostic */
/** @typedef {{branches: Schema[], diagnostic?: {key: string, values: Set<string>}}} DiscriminatorMatch */
/** @typedef {{atValue: WeakSet<object>, descendants: WeakSet<object>}} NarrowedUnion */

/** @param {string} pointer @param {readonly (string | number)[]} path */
export function appendPointer(pointer, path) {
    for (const token of path) {
        pointer +=
            "/" + String(token).replaceAll("~", "~0").replaceAll("/", "~1");
    }
    return pointer;
}

/** @param {unknown} spec */
export function indexOrigins(spec) {
    /** @type {WeakMap<object, string>} */
    const origins = new WeakMap();
    /** @param {unknown} value @param {string} pointer */
    function visit(value, pointer) {
        if (!value || typeof value !== "object") return;
        origins.set(value, pointer);
        for (const [key, child] of Object.entries(
            /** @type {Record<string, unknown>} */ (value)
        )) {
            visit(child, appendPointer(pointer, [key]));
        }
    }
    visit(spec, "");
    return origins;
}

/** @param {SchemaError[]} errors @param {Schema} schema */
export function formatSchemaDiagnostics(errors, schema) {
    const { diagnostics, scopes } = narrowUnions(errors, schema);
    const details = errors.filter(
        ({ keyword }) => keyword !== "anyOf" && keyword !== "oneOf"
    );
    const selected = details.filter((error) =>
        matchesSelectedBranches(error, scopes)
    );
    for (const {
        instancePath,
        keyword,
        params,
        message: original,
    } of selected.length || diagnostics.length ? selected : details) {
        let pointer = instancePath;
        let message = original ?? "Invalid value.";
        if (keyword === "required") {
            pointer = appendPointer(pointer, [params.missingProperty]);
            message = JSON.stringify(params.missingProperty) + " is required.";
        } else if (keyword === "additionalProperties") {
            pointer = appendPointer(pointer, [params.additionalProperty]);
            message =
                "Unexpected property " +
                JSON.stringify(params.additionalProperty) +
                ".";
        } else if (keyword === "enum") {
            message = expectedValues(params.allowedValues);
        } else if (keyword === "const") {
            message = "Expected " + JSON.stringify(params.allowedValue) + ".";
        }
        diagnostics.push({ pointer, message });
    }

    const unique = new Map(
        diagnostics.map((entry) => [
            entry.pointer + "\n" + entry.message,
            entry,
        ])
    );
    return [...unique.values()].sort(
        (left, right) =>
            right.pointer.split("/").length - left.pointer.split("/").length
    );
}

/** @param {Iterable<unknown>} values */
function expectedValues(values) {
    return (
        "Expected one of " +
        Array.from(values, (value) => JSON.stringify(value)).join(", ") +
        "."
    );
}

/**
 * Ajv keeps errors from every failed alternative. Verbose errors identify
 * their schema nodes even when shared refs obscure the branch in schemaPath.
 * @param {SchemaError[]} errors
 * @param {Schema} root
 */
function narrowUnions(errors, root) {
    /** @type {Map<string, Map<Schema, SchemaError>>} */
    const groups = new Map();
    for (const error of errors) {
        if (error.keyword !== "anyOf" && error.keyword !== "oneOf") continue;
        if (
            !error.data ||
            typeof error.data !== "object" ||
            Array.isArray(error.data)
        )
            continue;

        const group = groups.get(error.instancePath) ?? new Map();
        group.set(error.parentSchema, error);
        groups.set(error.instancePath, group);
    }

    /** @type {Map<string, NarrowedUnion>} */
    const scopes = new Map();
    /** @type {SchemaDiagnostic[]} */
    const diagnostics = [];

    // A selected parent rules out unions from rejected branches at child paths.
    for (const [path, group] of [...groups].sort(
        ([a], [b]) => a.length - b.length
    )) {
        const active = [...group.values()].filter((error) =>
            matchesSelectedBranches(error, scopes)
        );
        if (!active.length) continue;

        // Several failed unions can describe the same value. Expand their
        // alternatives together so a wider union cannot restore a branch
        // rejected by a narrower one at this path.
        const branches = expandAlternatives(
            active.flatMap((error) => error.schema),
            root
        );
        const objectBranches = branches.filter(
            (branch) =>
                !branch.type ||
                branch.type === "object" ||
                (Array.isArray(branch.type) && branch.type.includes("object"))
        );
        if (!objectBranches.length) continue;

        const data = /** @type {Record<string, unknown>} */ (active[0].data);
        const tag = selectDiscriminator(objectBranches, data, root);
        const selected = selectByShape(tag?.branches ?? objectBranches, data);
        if (selected.length === branches.length) continue;
        if (tag?.diagnostic) {
            diagnostics.push({
                pointer: appendPointer(path, [tag.diagnostic.key]),
                message: expectedValues(tag.diagnostic.values),
            });
        }

        const descendants = new WeakSet();
        for (const branch of selected)
            collectSchemas(branch, root, descendants);
        scopes.set(path, { atValue: new WeakSet(selected), descendants });
    }
    return { diagnostics, scopes };
}

/** @param {Schema[]} choices @param {Schema} root */
function expandAlternatives(choices, root) {
    /** @type {Set<Schema>} */
    const leaves = new Set();
    /** @type {Set<Schema>} */
    const seen = new Set();
    /** @param {Schema} choice */
    function visit(choice) {
        const branch = dereference(choice, root);
        if (!branch || typeof branch !== "object" || seen.has(branch)) return;
        seen.add(branch);
        const alternatives = branch.anyOf ?? branch.oneOf;
        if (alternatives) alternatives.forEach(visit);
        else leaves.add(branch);
    }
    choices.forEach(visit);
    return [...leaves];
}

/**
 * Find an authored field whose schema assigns different literal values to
 * the alternatives. Open options can still describe unrecognized values.
 * @param {Schema[]} branches
 * @param {Record<string, unknown>} data
 * @param {Schema} root
 * @returns {DiscriminatorMatch | undefined}
 */
function selectDiscriminator(branches, data, root) {
    if (branches.length < 2) return undefined;
    for (const key of Object.keys(data)) {
        const properties = branches.map((branch) =>
            dereference(branch.properties?.[key], root)
        );
        if (properties.some((property) => property === undefined)) continue;

        const patterns = properties.map((property) => {
            if (typeof property?.const === "string") return [property.const];
            if (
                property?.enum?.every(
                    (/** @type {unknown} */ value) => typeof value === "string"
                )
            ) {
                return /** @type {string[]} */ (property.enum);
            }
            return [];
        });
        const values = new Set(patterns.flat());
        if (values.size < 2) continue;

        const value = data[key];
        const matching =
            typeof value === "string"
                ? branches.filter((_branch, i) => patterns[i].includes(value))
                : [];
        if (matching.length) return { branches: matching };

        const open = branches.filter((_branch, i) => !patterns[i].length);
        if (open.length) return { branches: open };
        return { branches: [], diagnostic: { key, values } };
    }
    return undefined;
}

/** @param {Schema[]} branches @param {Record<string, unknown>} data */
function selectByShape(branches, data) {
    const keys = Object.keys(data);
    let bestScore = -1;
    let fewestMissing = Infinity;
    /** @type {Schema[]} */
    let best = [];
    for (const branch of branches) {
        const required = /** @type {string[]} */ (branch.required ?? []);
        const present = required.filter((key) =>
            Object.hasOwn(data, key)
        ).length;
        const declared = keys.filter((key) =>
            Object.hasOwn(branch.properties ?? {}, key)
        ).length;
        // Prefer evidence from authored fields. If the evidence ties, prefer
        // the branch that would require fewer additional properties.
        const score = present * (keys.length + 1) + declared;
        const missing = required.length - present;
        if (
            score > bestScore ||
            (score === bestScore && missing < fewestMissing)
        ) {
            bestScore = score;
            fewestMissing = missing;
            best = [branch];
        } else if (score === bestScore && missing === fewestMissing) {
            best.push(branch);
        }
    }
    return best;
}

/** @param {Schema | undefined} schema @param {Schema} root */
function dereference(schema, root) {
    const seen = new Set();
    while (schema?.$ref?.startsWith("#/") && !seen.has(schema)) {
        seen.add(schema);
        schema = decodeURIComponent(schema.$ref.slice(1))
            .slice(1)
            .split("/")
            .reduce(
                (node, part) =>
                    node?.[part.replaceAll("~1", "/").replaceAll("~0", "~")],
                root
            );
    }
    return schema;
}

/** @param {unknown} node @param {Schema} root @param {WeakSet<object>} allowed */
function collectSchemas(node, root, allowed) {
    if (!node || typeof node !== "object" || allowed.has(node)) return;
    allowed.add(node);
    const schema = /** @type {Schema} */ (node);
    if (schema.$ref) collectSchemas(dereference(schema, root), root, allowed);
    for (const child of Object.values(schema))
        collectSchemas(child, root, allowed);
}

/** @param {SchemaError} error @param {Map<string, NarrowedUnion>} scopes */
function matchesSelectedBranches(error, scopes) {
    let path = error.instancePath;
    while (true) {
        const scope = scopes.get(path);
        if (scope) {
            // A schema reached through a property applies below this value.
            // Recursive refs can mention sibling variants through children
            // such as templates, where those variants are still valid.
            const allowed =
                path === error.instancePath ? scope.atValue : scope.descendants;
            if (!allowed.has(error.parentSchema)) return false;
        }
        if (!path) return true;
        path = path.slice(0, path.lastIndexOf("/"));
    }
}
