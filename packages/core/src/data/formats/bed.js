import { isBedPlaceholder, parseBedRow } from "./bedFields.js";
import { registerReader } from "./builtInReader.js";

const blankLinePattern = /^\s*$/;
const controlLinePattern = /^\s*(?:browser\b|track\b|#)/;

/** @type {Promise<any> | undefined} */
let bedParserPromise;

async function loadBedParser() {
    bedParserPromise ??= import("@gmod/bed").then((mod) => mod.default);
    return bedParserPromise;
}

/**
 * Parse BED text data.
 *
 * @param {string} data
 * @returns {Promise<Record<string, any>[]>}
 */
export default async function bed(data) {
    const BED = await loadBedParser();
    const parser = new BED();
    let dataStarted = false;

    /** @type {Record<string, any>[]} */
    const rows = [];

    const lines = data.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.length == 0) {
            continue;
        }

        if (!dataStarted) {
            if (blankLinePattern.test(line) || controlLinePattern.test(line)) {
                continue;
            }
            dataStarted = true;
        }

        try {
            const row = parseBedRow(parser, line.split("\t"));
            // The parser uses a positional name for column 9 in shorter BED rows.
            const itemRgb = row.itemRgb ?? row.field8;
            row.itemRgb =
                itemRgb == null || isBedPlaceholder(itemRgb) ? null : itemRgb;
            rows.push(row);
        } catch (error) {
            throw new Error(
                `Cannot parse BED line ${i + 1}: ${
                    /** @type {Error} */ (error).message
                }`,
                { cause: error }
            );
        }
    }

    return rows;
}

registerReader("bed", bed);
