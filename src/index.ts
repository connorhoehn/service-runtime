// @connorhoehn/service-runtime — platform service-runtime conventions.
//
// Bundles the cross-cutting primitives every service in the platform needs:
//   - service-auth: HMAC-SHA256 envelope for service-to-service auth
//   - observability-base: pino logger factory + JSON health-handler with
//     per-check timeout
//   - webhook-signature: HMAC-SHA256 helpers for inbound webhook
//     verification (used by pipeline webhook today; LVS / GitHub-style
//     webhooks in any future service)
//   - http-raw: tiny `writeJson` / `writeError` / `readJsonBody` helpers for
//     raw `http.createServer` consumers (no Express). Pairs with
//     `requireServiceAuthRawHttp`.
//
// v0.3.0 introduced two subpath entry points:
//   - `@connorhoehn/service-runtime/express`  → Express-coupled middleware
//   - `@connorhoehn/service-runtime/raw-http` → raw `http.createServer` helpers
//
// Prefer the subpath imports for new code. The root re-exports below remain
// for one minor release as a compat shim.

export * from './service-auth';
export * from './http-service-auth';
export * from './observability-base';
export * from './webhook-signature';

// --- Lifecycle ---
export {
  createShutdownManager,
  drainHttpServer,
} from './lifecycle/graceful-shutdown';
export type {
  ShutdownHook,
  ShutdownManagerOptions,
  ShutdownManager,
} from './lifecycle/graceful-shutdown';

// --- Observability ---
export { withSpan, createTracer, context, trace } from './observability/span';

// --- Config ---
export { loadConfig, ConfigValidationError } from './config/load-config';
export type {
  ConfigField,
  ConfigFieldType,
  ConfigSchema,
  ConfigResult,
} from './config/load-config';
export {
  INSECURE_DEV_FLAG,
  insecureDevMode,
  assertDevShortcutAllowed,
  announceInsecureDevMode,
  resetInsecureDevModeAnnouncement,
} from './config/insecure-dev-mode';

// --- Request Context (non-middleware helpers; stay on root) ---
export {
  getCurrentRequestContext,
  runWithRequestContext,
  getCorrelationId,
  getUserId,
} from './context/request-context';
export type { RequestContext } from './context/request-context';

// --- JWT verifier core (stay on root; not Express- or raw-http-specific) ---
export { createJwtVerifier, JwtVerifyError } from './auth/verify-jwt';
export type {
  JwtPayload,
  JwtVerifyErrorReason,
  JwtVerifierOptions,
  JwtVerifier,
} from './auth/verify-jwt';

// =============================================================================
// COMPAT: retained for compatibility. Import from ./express or ./raw-http.
//
// Each re-export below is marked @deprecated. Consumers should migrate to the
// subpath entry points (`@connorhoehn/service-runtime/express` or
// `@connorhoehn/service-runtime/raw-http`) when migrating imports.
// =============================================================================

// --- COMPAT: Express middleware (moved to ./express in v0.3.0) ---

/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
export { requestContextMiddleware } from './context/request-context';
/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
export type { RequestContextMiddlewareOptions } from './context/request-context';

/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
export { requireJwtExpress } from './auth/express-jwt';
/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
export type { RequireJwtExpressOptions } from './auth/express-jwt';

/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
export { createCorsMiddlewareExpress } from './http/express-cors';

// --- COMPAT: raw-http helpers (moved to ./raw-http in v0.3.0) ---

/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export { requireJwt } from './auth/verify-jwt';

/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export { requireServiceAuthRawHttp } from './auth/require-service-auth-raw-http';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export type {
  ServiceContext,
  RequireServiceAuthRawHttpOptions,
} from './auth/require-service-auth-raw-http';

/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export { withRequestContextRawHttp } from './context/request-context';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export type { WithRequestContextRawHttpOptions } from './context/request-context';

/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export { createCorsMiddleware } from './http/cors';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export type { CorsOptions } from './http/cors';

/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export { writeJson, writeError } from './http-raw/write-json';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export type { WriteJsonOptions, WriteErrorOptions } from './http-raw/write-json';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export { readJsonBody, readRawBody } from './http-raw/read-json-body';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export type { ReadJsonBodyOptions } from './http-raw/read-json-body';
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
export {
  JsonBodyTooLargeError,
  JsonBodyParseError,
  JsonBodyTimeoutError,
} from './http-raw/errors';

export * from './capabilities';
