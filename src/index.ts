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
export { requireServiceAuthRawHttp } from './auth/require-service-auth-raw-http';
export type {
  ServiceContext,
  RequireServiceAuthRawHttpOptions,
} from './auth/require-service-auth-raw-http';

export { writeJson, writeError } from './http-raw/write-json';
export type { WriteJsonOptions, WriteErrorOptions } from './http-raw/write-json';
export { readJsonBody } from './http-raw/read-json-body';
export type { ReadJsonBodyOptions } from './http-raw/read-json-body';
export {
  JsonBodyTooLargeError,
  JsonBodyParseError,
  JsonBodyTimeoutError,
} from './http-raw/errors';
