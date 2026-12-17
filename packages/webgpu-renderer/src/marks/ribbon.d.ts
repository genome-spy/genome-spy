import type {
    RibbonMarkProperties,
    MarkConfig,
    MarkDefinition,
    TypedArray,
} from "../index.js";

export const ribbonMark: MarkDefinition<
    MarkConfig<"ribbon">,
    Record<string, TypedArray>,
    RibbonMarkProperties
>;
