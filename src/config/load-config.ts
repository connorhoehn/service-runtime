// src/config/load-config.ts
//
// Environment-variable config loader with collect-all-errors behaviour.
//
// loadConfig<T>(schema) reads env vars, coerces types, validates, and returns
// the typed config object. All errors are collected before throwing — so you
// see every misconfigured variable at once rather than one at a time.
//
// Uses `assertRequiredInProd` from DC for prod-only required vars when the
// caller passes `requiredEnvVar`. For simple required fields without a
// dynamic gate, the loader enforces them directly.

import { assertRequiredInProd } from 'distributed-core';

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
  [K in keyof S]: S[K]['type'] extends 'number'
    ? number
    : S[K]['type'] extends 'boolean'
    ? boolean
    : S[K]['type'] extends 'json'
    ? unknown
    : string;
};

export class ConfigValidationError extends Error {
  readonly errors: string[];
  constructor(errors: string[]) {
    super(`Config validation failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
    this.name = 'ConfigValidationError';
    this.errors = errors;
  }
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

function coerce(raw: string, type: ConfigFieldType, env: string): { value?: unknown; error?: string } {
  switch (type) {
    case 'string':
      return { value: raw };
    case 'number': {
      const n = Number(raw);
      if (Number.isNaN(n)) {
        return { error: `${env}: expected number, got "${raw}"` };
      }
      return { value: n };
    }
    case 'boolean': {
      if (raw === 'true' || raw === '1') return { value: true };
      if (raw === 'false' || raw === '0') return { value: false };
      return { error: `${env}: expected boolean (true/false/1/0), got "${raw}"` };
    }
    case 'json': {
      try {
        return { value: JSON.parse(raw) };
      } catch {
        return { error: `${env}: invalid JSON — ${raw}` };
      }
    }
  }
}

const noopLogger = {
  info: () => { /* noop */ },
  warn: () => { /* noop */ },
  error: () => { /* noop */ },
};

/**
 * Load and validate environment variables according to the schema.
 *
 * Collects ALL validation errors before throwing so every misconfigured
 * variable is visible at once.
 */
export async function loadConfig<S extends ConfigSchema>(
  schema: S,
  opts: LoadConfigOptions = {},
): Promise<ConfigResult<S>> {
  const env = opts.env ?? process.env;
  const logger = opts.logger ?? noopLogger;
  const errors: string[] = [];
  const result: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(schema)) {
    const raw = env[field.env];

    // prod-gated required: delegate to assertRequiredInProd
    if (field.requiredEnvVar && raw === undefined) {
      // Fire the gate (it logs internally). In prod it would call exit —
      // here we just note the error and continue collecting.
      const probeResult = await assertRequiredInProd(null, {
        requiredEnvVar: field.requiredEnvVar,
        logger,
        env,
        exit: () => {
          errors.push(`${field.env}: required in production (${field.requiredEnvVar}=true or NODE_ENV=production)`);
        },
      });
      if (!probeResult.ok && probeResult.required) {
        // error was pushed inside exit callback above
        continue;
      }
      // Not required in current env — use default or leave undefined.
      if (field.default !== undefined) {
        result[key] = field.default;
      }
      continue;
    }

    // Simple required check.
    if (raw === undefined || raw === '') {
      if (field.required) {
        errors.push(`${field.env}: required but not set`);
        continue;
      }
      if (field.default !== undefined) {
        result[key] = field.default;
      }
      continue;
    }

    // Coerce.
    const { value, error } = coerce(raw, field.type, field.env);
    if (error) {
      errors.push(error);
      continue;
    }

    // Validate.
    if (field.validate) {
      const msg = field.validate(value as never);
      if (msg) {
        errors.push(`${field.env}: ${msg}`);
        continue;
      }
    }

    result[key] = value;
  }

  if (errors.length > 0) {
    throw new ConfigValidationError(errors);
  }

  return result as ConfigResult<S>;
}
