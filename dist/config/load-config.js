"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfigValidationError = void 0;
exports.loadConfig = loadConfig;
const distributed_core_1 = require("distributed-core");
class ConfigValidationError extends Error {
    errors;
    constructor(errors) {
        super(`Config validation failed:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
        this.name = 'ConfigValidationError';
        this.errors = errors;
    }
}
exports.ConfigValidationError = ConfigValidationError;
function coerce(raw, type, env) {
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
            if (raw === 'true' || raw === '1')
                return { value: true };
            if (raw === 'false' || raw === '0')
                return { value: false };
            return { error: `${env}: expected boolean (true/false/1/0), got "${raw}"` };
        }
        case 'json': {
            try {
                return { value: JSON.parse(raw) };
            }
            catch {
                return { error: `${env}: invalid JSON — ${raw}` };
            }
        }
    }
}
const noopLogger = {
    info: () => { },
    warn: () => { },
    error: () => { },
};
/**
 * Load and validate environment variables according to the schema.
 *
 * Collects ALL validation errors before throwing so every misconfigured
 * variable is visible at once.
 */
async function loadConfig(schema, opts = {}) {
    const env = opts.env ?? process.env;
    const logger = opts.logger ?? noopLogger;
    const errors = [];
    const result = {};
    for (const [key, field] of Object.entries(schema)) {
        const raw = env[field.env];
        // prod-gated required: delegate to assertRequiredInProd
        if (field.requiredEnvVar && raw === undefined) {
            // Fire the gate (it logs internally). In prod it would call exit —
            // here we just note the error and continue collecting.
            const probeResult = await (0, distributed_core_1.assertRequiredInProd)(null, {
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
            const msg = field.validate(value);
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
    return result;
}
//# sourceMappingURL=load-config.js.map