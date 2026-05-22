"use strict";
// src/auth/express-jwt.ts
//
// Express middleware variant of the JWT verifier.
//
// Extracts the Bearer token from `Authorization` (or a custom header),
// verifies it via the injected `JwtVerifier`, and attaches the decoded
// payload to `req.jwt` (default) or `req.user` before calling `next()`.
// On failure responds 401 with `{ error: 'auth_failed', reason }`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireJwtExpress = requireJwtExpress;
const verify_jwt_1 = require("./verify-jwt");
/**
 * Express middleware that verifies a Bearer JWT using the given verifier.
 *
 * Attaches the decoded payload to `req.jwt` (or `req.user` if opted-in)
 * and calls `next()`. Responds 401 on missing or invalid tokens.
 */
function requireJwtExpress(verifier, opts) {
    const headerName = (opts?.headerName ?? 'authorization').toLowerCase();
    const prop = opts?.setUserOn === 'req.user' ? 'user' : 'jwt';
    return function jwtExpressMiddleware(req, res, next) {
        void runExpressJwtGate(verifier, headerName, prop, req, res, next);
    };
}
async function runExpressJwtGate(verifier, headerName, prop, req, res, next) {
    const header = req.headers[headerName];
    const headerValue = Array.isArray(header) ? header[0] : header;
    const token = typeof headerValue === 'string'
        ? headerValue.replace(/^Bearer /i, '') || null
        : null;
    // Reject if the header was missing or contained only "Bearer ".
    if (!token || token === headerValue) {
        // No Bearer prefix stripped means no Bearer token present.
        if (!headerValue || !/^Bearer /i.test(headerValue)) {
            res.status(401).json({ error: 'auth_failed', reason: 'missing' });
            return;
        }
    }
    let payload;
    try {
        payload = await verifier(token);
    }
    catch (e) {
        const reason = e instanceof verify_jwt_1.JwtVerifyError ? e.reason : 'bad-signature';
        res.status(401).json({ error: 'auth_failed', reason });
        return;
    }
    req[prop] = payload;
    next();
}
//# sourceMappingURL=express-jwt.js.map