import { EmbedOptions, EmbedResult } from "./embedApi.js";

/** Options for loading a Core specification in Node. */
export interface HeadlessOptions extends Pick<
    EmbedOptions,
    "namedDataProvider" | "getSpecOrigin" | "generators" | "configs"
> {
    /** Absolute HTTP(S) directory URL for relative resources. Overrides spec.baseUrl. */
    baseUrl?: string;
}

/**
 * The initialized Core instance. View handles support data and parameter
 * operations. Pixel bounds, layout notifications, and mark input require a
 * browser embed.
 */
export type HeadlessResult = Pick<
    EmbedResult,
    | "views"
    | "datasets"
    | "params"
    | "dataLoading"
    | "getScaleResolutionByName"
    | "finalize"
> & {
    /**
     * Waits for queued parameter and dataflow computations to settle.
     * Track network requests triggered by changes through `dataLoading`.
     */
    whenPropagated: () => Promise<void>;
};
