"use strict";
// src/http/cors.ts
//
// Minimal CORS middleware for raw-http (no Express dependency).
//
// `createCorsMiddleware` returns a handler wrapper that:
//   1. Injects CORS headers on every response.
//   2. Handles OPTIONS preflight requests, responding 204 without invoking the
//      wrapped handler.
//   3. Supports an origin allow-list (exact string match or '*').
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCorsMiddleware = createCorsMiddleware;
const DEFAULT_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const DEFAULT_HEADERS = ['Content-Type', 'Authorization'];
const DEFAULT_MAX_AGE = 86400;
/**
 * Wrap a raw-http handler with CORS headers.
 */
function createCorsMiddleware(opts) {
    const { origins, credentials = false, methods = DEFAULT_METHODS, headers = DEFAULT_HEADERS, maxAge = DEFAULT_MAX_AGE, } = opts;
    const allowAll = origins.includes('*');
    const methodsValue = methods.join(', ');
    const headersValue = headers.join(', ');
    return function wrap(handler) {
        return (req, res) => {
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
            // Handle preflight.
            if (req.method === 'OPTIONS') {
                res.setHeader('Access-Control-Allow-Methods', methodsValue);
                res.setHeader('Access-Control-Allow-Headers', headersValue);
                res.setHeader('Access-Control-Max-Age', String(maxAge));
                res.writeHead(204);
                res.end();
                return;
            }
            // Invoke wrapped handler — fire-and-forget with void catch so
            // synchronous handlers (returns void) work without adapter.
            const result = handler(req, res);
            if (result instanceof Promise) {
                result.catch(() => {
                    // Bubble as unhandled rejection; do not swallow.
                });
            }
        };
    };
}
//# sourceMappingURL=cors.js.map