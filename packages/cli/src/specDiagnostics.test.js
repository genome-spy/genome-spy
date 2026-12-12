import Ajv from "ajv";
import { expect, test } from "vitest";
import { formatSchemaDiagnostics } from "./specDiagnostics.js";

const backends = {
    table: {
        type: "object",
        properties: { backend: { const: "data" }, data: { type: "object" } },
        required: ["backend", "data"],
        additionalProperties: false,
    },
    signal: {
        type: "object",
        properties: { backend: { const: "figwig" }, url: { type: "string" } },
        required: ["backend", "url"],
        additionalProperties: false,
    },
};

/** @param {import("ajv").AnySchemaObject} schema @param {unknown} data */
function diagnose(schema, data) {
    const validate = new Ajv.default({
        allErrors: true,
        strict: false,
        verbose: true,
    }).compile(schema);
    expect(validate(data)).toBe(false);
    return formatSchemaDiagnostics(validate.errors, schema);
}

test("infers a backend discriminator through schema references", () => {
    const schema = {
        definitions: backends,
        anyOf: [
            { $ref: "#/definitions/table" },
            { $ref: "#/definitions/signal" },
        ],
    };

    const known = diagnose(schema, { backend: "figwig", urll: "tracks.fw" });
    expect(known.map(({ pointer }) => pointer)).toEqual(["/url", "/urll"]);

    const unknown = diagnose(schema, { backend: "figwog", url: "tracks.fw" });
    expect(unknown).toEqual([
        { pointer: "/backend", message: 'Expected one of "data", "figwig".' },
    ]);
});

test("uses the open branch for custom values of an otherwise tagged field", () => {
    const custom = {
        type: "object",
        properties: {
            backend: { type: "string" },
            connection: { type: "string" },
        },
        required: ["backend", "connection"],
        additionalProperties: false,
    };
    const schema = { anyOf: [backends.table, backends.signal, custom] };

    expect(diagnose(schema, { backend: "custom" })).toEqual([
        { pointer: "/connection", message: '"connection" is required.' },
    ]);
});
