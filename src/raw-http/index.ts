// @connorhoehn/service-runtime/raw-http
//
// Helpers for services that use Node's built-in `http.createServer` (no
// Express). Subpath entry point introduced in v0.3.0 so consumers can avoid
// pulling Express types/runtime in via the root barrel.
//
// Compat: these names are still re-exported from the root barrel until
// v0.4.0. Prefer this entry point for new code.

// --- Auth ---
export { requireJwt } from '../auth/verify-jwt';
export { requireServiceAuthRawHttp } from '../auth/require-service-auth-raw-http';
export type {
  ServiceContext,
  RequireServiceAuthRawHttpOptions,
} from '../auth/require-service-auth-raw-http';

// --- Request context ---
export { withRequestContextRawHttp } from '../context/request-context';
export type { WithRequestContextRawHttpOptions } from '../context/request-context';

// --- CORS ---
export { createCorsMiddleware } from '../http/cors';
export type { CorsOptions } from '../http/cors';

// --- JSON body helpers ---
export { writeJson, writeError } from '../http-raw/write-json';
export type { WriteJsonOptions, WriteErrorOptions } from '../http-raw/write-json';
export { readJsonBody, readRawBody } from '../http-raw/read-json-body';
export type { ReadJsonBodyOptions } from '../http-raw/read-json-body';
export {
  JsonBodyTooLargeError,
  JsonBodyParseError,
  JsonBodyTimeoutError,
} from '../http-raw/errors';
