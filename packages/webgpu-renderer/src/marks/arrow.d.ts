import type {
    ArrowMarkProperties,
    MarkConfig,
    SeriesMarkDefinition,
    TypedArray,
} from "../index.js";

export const ARROW_DIRECTIONS: Readonly<{
    forward: 0;
    reverse: 1;
    both: 2;
    /** A flat-ended stem. Draws nothing when the stem is disabled. */
    none: 3;
}>;

export const arrowMark: SeriesMarkDefinition<
    MarkConfig<"arrow">,
    Record<string, TypedArray>,
    ArrowMarkProperties
>;
