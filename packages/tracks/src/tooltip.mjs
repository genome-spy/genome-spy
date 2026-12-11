/** @typedef {{ readonly key: string, readonly value: unknown }} TooltipRow */

/**
 * Display complete source values using the rows resolved by GenomeSpy.
 * @param {Readonly<Record<string, unknown>>} _datum
 * @param {unknown} _mark
 * @param {Readonly<Record<string, unknown>>} [_params]
 * @param {{ tooltipRows?: readonly TooltipRow[], genomicRows?: readonly TooltipRow[] }} [context]
 * @returns {Promise<HTMLTableElement>}
 */
export async function fullTextTooltip(_datum, _mark, _params, context) {
    const table = document.createElement("table");
    table.className = "attributes";
    for (const { key, value } of [
        ...(context?.genomicRows ?? []),
        ...(context?.tooltipRows ?? []),
    ]) {
        if (value === null || value === undefined || value === "") continue;
        if (typeof value !== "string" && typeof value !== "number")
            throw new Error(`Invalid tooltip value: ${key}`);

        const row = table.insertRow();
        const label = document.createElement("th");
        label.scope = "row";
        label.textContent = key;
        const cell = document.createElement("td");
        cell.style.overflowWrap = "anywhere";
        cell.textContent = String(value);
        row.append(label, cell);
    }
    return table;
}
