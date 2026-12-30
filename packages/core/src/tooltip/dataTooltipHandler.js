import { html } from "lit";
import { splitAccessPath } from "vega-util";
import { getEncoderDataAccessor, isFieldDef } from "../encoder/encoder.js";
import { shallowArrayEquals } from "../utils/arrayUtils.js";
import formatObject from "../utils/formatObject.js";
import { flattenDatumRows } from "./flattenDatumRows.js";
import { isColorChannel } from "../encoder/channels.js";
import createTooltipContext from "./tooltipContext.js";

/**
 * @type {import("./tooltipHandler.js").TooltipHandler}
 */
export default async function dataTooltipHandler(datum, mark, params, context) {
    /**
     * @param {string} fieldPath
     * @returns {string}
     */
    // Tooltip rows are flattened using dot notation. Normalize encoded field
    // access paths (for example bracket syntax) to the same shape.
    const normalizeFieldPath = (fieldPath) =>
        splitAccessPath(fieldPath).join(".");

    const {
        swatches,
        genomicRows = [],
        hiddenRowKeys,
        tooltipRows,
        flattenDatumRows: flatten,
    } = context ?? createTooltipContext(datum, mark, params);
    const colors = Object.entries(mark.encoders).filter(([channel]) =>
        isColorChannel(channel)
    );

    /** @param {import("./tooltipHandler.js").TooltipRow} row */
    function legend({ sourceField, key, value, formatted }) {
        const field = sourceField ?? key;
        for (const [channel, encoder] of colors) {
            const accessor = encoder && getEncoderDataAccessor(encoder);
            if (!accessor) continue;

            // Configured rows retain the original path, including literal dots.
            const { channelDef } = accessor;
            const direct = isFieldDef(channelDef);
            const matches =
                sourceField && direct
                    ? shallowArrayEquals(
                          splitAccessPath(channelDef.field),
                          splitAccessPath(sourceField)
                      )
                    : accessor.fields.some(
                          (path) =>
                              path === field ||
                              normalizeFieldPath(path) === field
                      );
            if (!matches) continue;

            const color = swatches ? swatches.get(channel) : encoder(datum);
            if (color != null) {
                const swatch = html`<span
                    class="color-legend"
                    style=${"background-color: " + String(color)}
                ></span>`;
                const label =
                    !formatted && (sourceField || !tooltipRows) && direct
                        ? mark.unitView
                              .getEncodingScaleResolution(accessor.scaleChannel)
                              .labels?.get(value)
                        : undefined;
                return { swatch, label };
            }
            // An unmapped value gets an outline. Missing values have no swatch.
            if (value != null && !Number.isNaN(value))
                return {
                    swatch: html`<span
                        class="color-legend color-legend-unmapped"
                    ></span>`,
                };
            return;
        }
    }

    const rows = tooltipRows ?? flatten?.() ?? flattenDatumRows(datum);
    const orderedRows = [...genomicRows, ...rows];
    const sampleField = mark.encoding.sample?.field;
    const sampleKey =
        sampleField == null ? undefined : normalizeFieldPath(sampleField);
    const tableContents = orderedRows.map((row, index) => {
        const { swatch, label } = legend(row) ?? {};
        if (
            !tooltipRows &&
            index >= genomicRows.length &&
            !swatch &&
            hiddenRowKeys?.includes(row.key)
        )
            return;
        const fullSampleName =
            sampleKey !== undefined &&
            typeof row.value === "string" &&
            (row.sourceField
                ? normalizeFieldPath(row.sourceField)
                : row.key) === sampleKey;
        const value =
            row.formatted || fullSampleName
                ? row.value
                : formatObject(row.value);
        return html`
            <tr>
                <th>${row.key}</th>
                <td>${label ?? value} ${swatch}</td>
            </tr>
        `;
    });

    if (!tableContents.some(Boolean)) return;

    const table = html`
        <table class="attributes">
            ${tableContents}
        </table>
    `;

    const titleText = mark.unitView.getTitleText();
    const title = titleText
        ? html`
              <div class="title">
                  <strong>${titleText}</strong>
              </div>
          `
        : "";

    return html`${title}${table}`;
}
