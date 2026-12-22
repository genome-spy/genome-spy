import type {
    RibbonMarkProperties,
    MarkConfig,
    SeriesMarkDefinition,
    TypedArray,
} from "../index.js";

export const ribbonMark: SeriesMarkDefinition<
    MarkConfig<"ribbon">,
    Record<string, TypedArray>,
    RibbonMarkProperties
>;
