/** @typedef {import("../types/embedApi.js").SpecLocation} SpecLocation */
/** @typedef {(error: unknown) => unknown} ErrorDecorator */
/** @typedef {SpecLocation | ErrorDecorator} ErrorContext */

export class MissingFieldError extends Error {}

/**
 * Returns the nearest specification location on an error or its causes.
 * @param {unknown} error
 * @returns {SpecLocation | undefined}
 */
export function getSpecErrorLocation(error) {
    const seen = new Set();
    while (error instanceof Error && !seen.has(error)) {
        seen.add(error);
        const location = /** @type {Error & {specLocation?: SpecLocation}} */ (
            error
        ).specLocation;
        if (location) return location;
        error = error.cause;
    }
}

/**
 * Adds diagnostic context without replacing a more specific error location.
 * @param {unknown} error
 * @param {ErrorContext | undefined} diagnostic
 */
export function annotateSpecError(error, diagnostic) {
    if (typeof diagnostic === "function") return diagnostic(error);
    if (error instanceof Error && diagnostic && !getSpecErrorLocation(error)) {
        Object.assign(error, { specLocation: diagnostic });
    }
    return error;
}

/**
 * @param {string} field
 * @param {string[]} available
 * @param {ErrorContext} [diagnostic]
 */
export function missingFieldError(field, available, diagnostic) {
    const message = `Invalid field "${field}". Available fields or properties: ${available.join(", ")}`;
    return annotateSpecError(new MissingFieldError(message), diagnostic);
}

/**
 * @template Input, Value
 * @param {(input: Input) => Value} read
 * @param {ErrorContext} diagnostic
 */
export function withReadError(read, diagnostic) {
    return (/** @type {Input} */ input) => {
        try {
            return read(input);
        } catch (error) {
            throw annotateSpecError(error, diagnostic);
        }
    };
}
