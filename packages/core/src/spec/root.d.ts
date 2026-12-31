import { GenomeConfig, GenomeDefinition } from "./genome.js";
import { BuiltInThemeName, ConfigSpec } from "./config.js";
import { ViewSpec } from "./view.js";
import { ExprRef } from "./parameter.js";

export type NamedGenomeConfig = GenomeDefinition | Record<string, never>;

export interface RootConfig {
    $schema?: string;

    /**
     * Named genome assembly definitions.
     *
     * Each object key is the assembly name.
     */
    genomes?: Record<string, NamedGenomeConfig>;

    /**
     * Default assembly for locus scales that do not define `scale.assembly`.
     *
     * Can reference either a key in `genomes` or a built-in assembly name.
     */
    assembly?: string;

    /**
     * @deprecated Legacy root-level genome config. Use `genomes` and `assembly` instead.
     */
    genome?: GenomeConfig;

    baseUrl?: string;

    /**
     * Canvas color, overriding `config.background` and the selected theme.
     * Expressions use the root parameter scope and update both the canvas
     * and the default export background when dependencies change.
     * An expression resolving to `null` makes the canvas transparent; exports
     * use white unless their background is explicitly set to `null`.
     */
    background?: string | ExprRef;

    /**
     * Global configuration defaults and theme tokens.
     *
     * The configuration is inherited by descendant views and can be overridden
     * by view-local `config`.
     * An array merges objects and registered configuration names from left to right.
     */
    config?: ConfigSpec;

    /**
     * Selects built-in theme preset(s) for the whole visualization.
     */
    theme?: BuiltInThemeName | BuiltInThemeName[];
}

export type RootSpec = ViewSpec & RootConfig;
