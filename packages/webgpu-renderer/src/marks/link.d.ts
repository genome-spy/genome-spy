import type {
    LinkMarkProperties,
    MarkConfig,
    SeriesMarkDefinition,
    TypedArray,
} from "../index.js";

export const linkMark: SeriesMarkDefinition<
    MarkConfig<"link">,
    Record<string, TypedArray>,
    LinkMarkProperties
>;
