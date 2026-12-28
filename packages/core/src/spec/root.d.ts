import { GenomeConfig, GenomeDefinition } from "./genome.js";
import { GenomeSpyConfig } from "./config.js";
import { ViewSpec } from "./view.js";
import { ExprRef } from "./parameter.js";

export type NamedGenomeConfig = GenomeDefinition | Record<string, never>;

/** A built-in or host-provided name, or an inline configuration. */
export type Theme = string | GenomeSpyConfig;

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
     * Background color of the canvas. Expressions use the root parameter scope
     * and update the canvas and default export background when dependencies change.
     * An expression resolving to `null` makes the canvas transparent; exports
     * use white unless their background is explicitly set to `null`.
     */
    background?: string | ExprRef;

    /**
     * Global configuration defaults and theme tokens.
     *
     * The configuration is inherited by descendant views and can be overridden
     * by view-local `config` objects.
     */
    config?: GenomeSpyConfig;

    /**
     * Apply themes to the whole visualization. Later entries override earlier
     * ones, and the root `config` overrides all themes.
     */
    theme?: Theme | Theme[];
}

export type RootSpec = ViewSpec & RootConfig;
