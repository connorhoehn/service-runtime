// @connorhoehn/service-runtime/express
//
// Express-coupled middleware factories. Subpath entry point introduced in
// v0.3.0 to let services depend on raw-http helpers without pulling Express
// types or runtime deps into their bundle.
//
// Compat: these names are still re-exported from the root barrel until
// v0.4.0. Prefer this entry point for new code.

export { requestContextMiddleware } from '../context/request-context';
export type { RequestContextMiddlewareOptions } from '../context/request-context';

export { requireJwtExpress } from '../auth/express-jwt';
export type { RequireJwtExpressOptions } from '../auth/express-jwt';

export { createCorsMiddlewareExpress } from '../http/express-cors';
