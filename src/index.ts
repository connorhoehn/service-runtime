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

export * from './service-auth';
export * from './observability-base';
export * from './webhook-signature';

// --- Auth ---
export { requireServiceAuthRawHttp } from './auth/require-service-auth-raw-http';
export type {
  ServiceContext,
  RequireServiceAuthRawHttpOptions,
} from './auth/require-service-auth-raw-http';
export {
  createJwtVerifier,
  requireJwt,
  JwtVerifyError,
} from './auth/verify-jwt';
export type {
  JwtPayload,
  JwtVerifyErrorReason,
  JwtVerifierOptions,
  JwtVerifier,
} from './auth/verify-jwt';
export { requireJwtExpress } from './auth/express-jwt';
export type { RequireJwtExpressOptions } from './auth/express-jwt';

// --- HTTP ---
export { writeJson, writeError } from './http-raw/write-json';
export type { WriteJsonOptions, WriteErrorOptions } from './http-raw/write-json';
export { readJsonBody } from './http-raw/read-json-body';
export type { ReadJsonBodyOptions } from './http-raw/read-json-body';
export {
  JsonBodyTooLargeError,
  JsonBodyParseError,
  JsonBodyTimeoutError,
} from './http-raw/errors';
export { createCorsMiddleware } from './http/cors';
export type { CorsOptions } from './http/cors';
export { createCorsMiddlewareExpress } from './http/express-cors';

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

// --- Request Context ---
export {
  getCurrentRequestContext,
  runWithRequestContext,
  getCorrelationId,
  getUserId,
  requestContextMiddleware,
  withRequestContextRawHttp,
} from './context/request-context';
export type {
  RequestContext,
  RequestContextMiddlewareOptions,
  WithRequestContextRawHttpOptions,
} from './context/request-context';
