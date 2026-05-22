export type ConfigFieldType = 'string' | 'number' | 'boolean' | 'json';
export interface ConfigField<T = unknown> {
    /** Environment variable name. */
    env: string;
    /** Coercion target. */
    type: ConfigFieldType;
    /** Whether the field is required (missing → error). Default: false. */
    required?: boolean;
    /**
     * Env var name whose `true`/`false` value gates prod-required behaviour via
     * `assertRequiredInProd`. When set, the field is only required when running
     * in production (NODE_ENV=production) or when this env var is `'true'`.
     * Mutually exclusive with `required`.
     */
    requiredEnvVar?: string;
    /** Fallback value when the env var is absent. */
    default?: T;
    /**
     * Optional post-coercion validator. Return a string to signal a validation
     * error; return undefined / void to signal success.
     */
    validate?: (value: T) => string | undefined | void;
}
export type ConfigSchema = Record<string, ConfigField>;
export type ConfigResult<S extends ConfigSchema> = {
    [K in keyof S]: S[K]['type'] extends 'number' ? number : S[K]['type'] extends 'boolean' ? boolean : S[K]['type'] extends 'json' ? unknown : string;
};
export declare class ConfigValidationError extends Error {
    readonly errors: string[];
    constructor(errors: string[]);
}
interface LoadConfigOptions {
    /** Env snapshot. Defaults to `process.env`. Override in tests. */
    env?: NodeJS.ProcessEnv;
    /**
     * Logger for `assertRequiredInProd` warnings. Required only when any field
     * uses `requiredEnvVar`. Defaults to a no-op logger.
     */
    logger?: {
        info: (...args: unknown[]) => void;
        warn: (...args: unknown[]) => void;
        error: (...args: unknown[]) => void;
    };
}
/**
 * Load and validate environment variables according to the schema.
 *
 * Collects ALL validation errors before throwing so every misconfigured
 * variable is visible at once.
 */
export declare function loadConfig<S extends ConfigSchema>(schema: S, opts?: LoadConfigOptions): Promise<ConfigResult<S>>;
export {};
//# sourceMappingURL=load-config.d.ts.map