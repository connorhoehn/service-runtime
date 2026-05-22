"use strict";
// src/auth/verify-jwt.ts
//
// Cognito-style RS256 + JWKS JWT verifier.
//
// `createJwtVerifier` returns a per-token async verifier that:
//   1. Fetches the JWKS from the configured URI (cached per cacheMaxAge).
//   2. Verifies the RS256 signature, expiry, issuer, and audience.
//   3. Returns the decoded JwtPayload on success, throws JwtVerifyError on any failure.
//
// `requireJwt` wraps a raw-http handler with a Bearer-token extraction +
// verification gate, matching the pattern of `requireServiceAuthRawHttp`.
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.JwtVerifyError = void 0;
exports.createJwtVerifier = createJwtVerifier;
exports.requireJwt = requireJwt;
const jwt = __importStar(require("jsonwebtoken"));
const jwks_rsa_1 = __importDefault(require("jwks-rsa"));
class JwtVerifyError extends Error {
    reason;
    constructor(reason, message) {
        super(message);
        this.name = 'JwtVerifyError';
        this.reason = reason;
    }
}
exports.JwtVerifyError = JwtVerifyError;
/**
 * Build a JWT verifier for a Cognito (or any RS256 OIDC) issuer.
 */
function createJwtVerifier(opts) {
    const { issuer, audience, jwksUri, cacheMaxAge = 10 * 60 * 1000 } = opts;
    const jwksClient = (0, jwks_rsa_1.default)({
        jwksUri,
        cache: true,
        cacheMaxAge,
        rateLimit: true,
    });
    function getSigningKey(header) {
        return new Promise((resolve, reject) => {
            if (!header.kid) {
                return reject(new JwtVerifyError('bad-signature', 'JWT header missing kid'));
            }
            jwksClient.getSigningKey(header.kid, (err, key) => {
                if (err || !key) {
                    return reject(new JwtVerifyError('bad-signature', `JWKS key fetch failed: ${err?.message ?? 'no key'}`));
                }
                resolve(key.getPublicKey());
            });
        });
    }
    return async function verifyJwt(token) {
        if (!token || typeof token !== 'string') {
            throw new JwtVerifyError('missing', 'No token provided');
        }
        // Decode header first to get kid for JWKS lookup.
        const decoded = jwt.decode(token, { complete: true });
        if (!decoded || typeof decoded === 'string' || !decoded.header) {
            throw new JwtVerifyError('bad-signature', 'Token could not be decoded');
        }
        let signingKey;
        try {
            signingKey = await getSigningKey(decoded.header);
        }
        catch (err) {
            if (err instanceof JwtVerifyError)
                throw err;
            throw new JwtVerifyError('bad-signature', `Signing key error: ${String(err)}`);
        }
        return new Promise((resolve, reject) => {
            jwt.verify(token, signingKey, {
                algorithms: ['RS256'],
                issuer,
                audience,
            }, (err, payload) => {
                if (err) {
                    if (err instanceof jwt.TokenExpiredError) {
                        return reject(new JwtVerifyError('expired', 'Token has expired'));
                    }
                    if (err instanceof jwt.JsonWebTokenError) {
                        const msg = err.message ?? '';
                        if (msg.includes('audience')) {
                            return reject(new JwtVerifyError('wrong-audience', `Wrong audience: ${msg}`));
                        }
                        return reject(new JwtVerifyError('bad-signature', `Invalid token: ${msg}`));
                    }
                    return reject(new JwtVerifyError('bad-signature', `Verification failed: ${String(err)}`));
                }
                if (!payload || typeof payload === 'string') {
                    return reject(new JwtVerifyError('bad-signature', 'Empty payload'));
                }
                resolve(payload);
            });
        });
    };
}
function writeJsonResponse(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}
/**
 * Wrap a raw-http handler with JWT Bearer authentication.
 *
 * Extracts the Bearer token from `Authorization`, verifies it, attaches
 * `req.jwtPayload`, and invokes the handler. On failure, responds 401.
 */
function requireJwt(verifier) {
    return function wrap(handler) {
        return (req, res) => {
            runJwtGate(verifier, handler, req, res).catch((err) => {
                if (!res.headersSent) {
                    writeJsonResponse(res, 500, { error: 'internal_error', code: 'JWT_GATE_ERROR' });
                }
                else if (!res.writableEnded) {
                    res.end();
                }
                // Let the error propagate as an unhandled rejection so process-level
                // reporters (pino, sentry) still see it.
                void err;
            });
        };
    };
}
async function runJwtGate(verifier, handler, req, res) {
    const authHeader = req.headers['authorization'];
    const headerValue = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    if (!headerValue || !headerValue.startsWith('Bearer ')) {
        writeJsonResponse(res, 401, {
            error: 'unauthorized',
            code: 'JWT_MISSING',
            reason: 'missing',
        });
        return;
    }
    const token = headerValue.slice(7).trim();
    let payload;
    try {
        payload = await verifier(token);
    }
    catch (err) {
        const reason = err instanceof JwtVerifyError ? err.reason : 'bad-signature';
        const status = reason === 'missing' ? 401 : 401;
        writeJsonResponse(res, status, {
            error: 'unauthorized',
            code: 'JWT_INVALID',
            reason,
        });
        return;
    }
    req.jwtPayload = payload;
    await handler(req, res);
}
//# sourceMappingURL=verify-jwt.js.map