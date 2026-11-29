import { isDiscrete } from "vega-scale";
import { asArray } from "@genome-spy/core/utils/arrayUtils.js";

/**
 * Creates a facet-aware datum lookup function for a UnitView.
 *
 * @param {import("@genome-spy/core/view/unitView.js").default} view
 * @param {import("@genome-spy/core/data/dataReadout.js").DataReadout} [readout]
 * @returns {(sampleId: import("@genome-spy/core/spec/channel.js").Scalar, x: import("@genome-spy/core/spec/channel.js").Scalar) => import("@genome-spy/core/data/dataReadout.js").Datum}
 */
export function createDatumAtAccessor(view, readout = view.getDataReadout()) {
    const xAccessor = view.getDataAccessor("x");
    const x2Accessor = view.getDataAccessor("x2");
    const scaleType = view.getScaleResolution("x")?.getScale()?.type;
    const isDiscreteScale = scaleType ? isDiscrete(scaleType) : false;
    const useRange = !isDiscreteScale && !!x2Accessor;

    if (!readout || !xAccessor) {
        return () => undefined;
    }

    return (sampleId, x) => {
        const rows = readout.getFacetRows(asArray(sampleId));
        if (!rows) return;
        return Iterator.from(rows).find(
            useRange
                ? (datum) => x >= xAccessor(datum) && x < x2Accessor(datum)
                : (datum) => x == xAccessor(datum)
        );
    };
}
