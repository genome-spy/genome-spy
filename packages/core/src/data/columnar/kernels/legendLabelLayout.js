/**
 * @param {unknown} symbolSize
 * @param {unknown} symbolStrokeWidth
 */
function getSymbolExtent(symbolSize, symbolStrokeWidth) {
    const size = Number(symbolSize);
    const area = Number.isFinite(size) && size >= 0 ? size : 100;
    const strokeWidth = Number(symbolStrokeWidth);
    return Math.sqrt(area) + (Number.isFinite(strokeWidth) ? strokeWidth : 0);
}

/** @param {number} count */
function createLayoutColumns(count) {
    return {
        row: new Float64Array(count),
        column: new Float64Array(count),
        symbolX: new Float64Array(count),
        symbolX2: new Float64Array(count),
        entryX: new Float64Array(count),
        entryY: new Float64Array(count),
        entryWidth: new Float64Array(count),
        entryHeight: new Float64Array(count),
        labelX: new Float64Array(count),
        labelY: new Float64Array(count),
    };
}

/**
 * Compute layout columns in logical legend-entry order.
 * @param {import("../../../spec/transform.js").PackLegendLabelsParams} spec
 * @param {number} count
 * @param {(index: number) => number} labelWidth
 * @param {(index: number) => unknown} symbolSize
 * @param {(index: number) => unknown} symbolStrokeWidth
 * @param {number | undefined} yExtent
 * @param {Float64Array} [spans]
 */
export function layoutLegendLabels(
    spec,
    count,
    labelWidth,
    symbolSize,
    symbolStrokeWidth,
    yExtent,
    spans
) {
    const horizontal = spec.direction === "horizontal";
    const columns = spec.columns > 0 ? spec.columns : horizontal ? count : 1;
    const rows = Math.ceil(count / Math.max(columns, 1));
    const columnPadding = spec.columnPadding ?? 0;
    const rowPadding = spec.rowPadding ?? 0;
    const labelOffset = spec.labelOffset ?? 0;
    const fontSize = spec.fontSize ?? 10;
    const xOffset = spec.xOffset ?? 0;
    const yOffset = spec.yOffset ?? 0;
    const symbolOffset = spec.symbolOffset ?? 0;

    const columnSymbolExtents = new Float64Array(columns);
    const columnLabelWidths = new Float64Array(columns);
    const rowHeights = new Float64Array(rows);
    const output = createLayoutColumns(count);

    for (let index = 0; index < count; index++) {
        const row = horizontal ? Math.floor(index / columns) : index % rows;
        const column = horizontal ? index % columns : Math.floor(index / rows);
        output.row[index] = row;
        output.column[index] = column;

        const symbolExtent = getSymbolExtent(
            symbolSize(index),
            symbolStrokeWidth(index)
        );
        columnSymbolExtents[column] = Math.max(
            columnSymbolExtents[column],
            symbolExtent
        );
        columnLabelWidths[column] = Math.max(
            columnLabelWidths[column],
            labelWidth(index)
        );
        rowHeights[row] = Math.max(
            rowHeights[row],
            symbolExtent,
            fontSize + (spans?.[index] ?? 0)
        );
    }

    const columnWidths = new Float64Array(columns);
    const columnX = new Float64Array(columns);
    for (let column = 0, x = 0; column < columns; column++) {
        const width =
            columnSymbolExtents[column] +
            labelOffset +
            columnLabelWidths[column];
        columnX[column] = x;
        columnWidths[column] = width;
        x += width + columnPadding;
    }

    const rowY = new Float64Array(rows);
    for (let row = 0, y = 0; row < rows; row++) {
        rowY[row] = y;
        y += rowHeights[row] + rowPadding;
    }

    for (let index = 0; index < count; index++) {
        const row = output.row[index];
        const column = output.column[index];
        const x = columnX[column];
        const y = rowY[row];
        const symbolSlotWidth = columnSymbolExtents[column];
        const height = rowHeights[row];

        output.symbolX[index] = x + xOffset + symbolOffset;
        output.symbolX2[index] = x + xOffset + symbolOffset + symbolSlotWidth;
        output.entryX[index] = x + xOffset + symbolOffset + symbolSlotWidth / 2;
        output.entryY[index] = y + yOffset;
        output.entryWidth[index] = columnWidths[column];
        output.entryHeight[index] = height;
        output.labelX[index] = x + xOffset + symbolSlotWidth + labelOffset;
        output.labelY[index] = y + yOffset + height / 2;
    }

    if (spans) Object.assign(output, { labelSpan: spans });
    return yExtent == null
        ? output
        : {
              ...output,
              entryY2: output.entryY.map((y) => yExtent - y),
              labelY2: output.labelY.map((y) => yExtent - y),
          };
}
