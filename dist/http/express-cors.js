"use strict";
// src/http/express-cors.ts
//
// Express middleware variant of the CORS handler.
//
// Matches the option shape of `createCorsMiddleware` (raw-http) exactly so
// the two can be swapped without behavior changes.  The only difference is
// the function signature: this returns an Express-style
// `(req, res, next) => void` instead of a raw-http handler wrapper.
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCorsMiddlewareExpress = createCorsMiddlewareExpress;
const DEFAULT_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const DEFAULT_HEADERS = ['Content-Type', 'Authorization'];
const DEFAULT_MAX_AGE = 86400;
/**
 * Returns an Express CORS middleware that mirrors the behavior of
 * `createCorsMiddleware` from the raw-http module.
 *
 * - Injects `Access-Control-Allow-Origin` (and optionally `Credentials`)
 *   on every response whose `Origin` header is in the allow-list.
 * - Responds `204 No Content` to preflight `OPTIONS` requests without
 *   calling `next()`.
 * - Passes all other requests to `next()`.
 */
function createCorsMiddlewareExpress(opts) {
    const { origins, credentials = false, methods = DEFAULT_METHODS, headers = DEFAULT_HEADERS, maxAge = DEFAULT_MAX_AGE, } = opts;
    const allowAll = origins.includes('*');
    const methodsValue = methods.join(', ');
    const headersValue = headers.join(', ');
    return function corsExpressMiddleware(req, res, next) {
        const origin = req.headers['origin'];
        const originValue = Array.isArray(origin) ? origin[0] : origin;
        // Determine whether to reflect this origin.
        let allowOrigin;
        if (allowAll) {
            allowOrigin = originValue ?? '*';
        }
        else if (originValue && origins.includes(originValue)) {
            allowOrigin = originValue;
        }
        if (allowOrigin) {
            res.setHeader('Access-Control-Allow-Origin', allowOrigin);
            if (credentials) {
                res.setHeader('Access-Control-Allow-Credentials', 'true');
            }
            if (!allowAll) {
                res.setHeader('Vary', 'Origin');
            }
        }
        // Handle preflight — respond 204, do NOT call next().
        if (req.method === 'OPTIONS') {
            res.setHeader('Access-Control-Allow-Methods', methodsValue);
            res.setHeader('Access-Control-Allow-Headers', headersValue);
            res.setHeader('Access-Control-Max-Age', String(maxAge));
            res.status(204).end();
            return;
        }
        next();
    };
}
//# sourceMappingURL=express-cors.js.map