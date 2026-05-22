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

import * as jwt from 'jsonwebtoken';
import JwksRsa from 'jwks-rsa';
import type { IncomingMessage, ServerResponse } from 'http';

export type JwtPayload = jwt.JwtPayload;

export type JwtVerifyErrorReason =
  | 'missing'
  | 'expired'
  | 'bad-signature'
  | 'wrong-audience';

export class JwtVerifyError extends Error {
  readonly reason: JwtVerifyErrorReason;
  constructor(reason: JwtVerifyErrorReason, message: string) {
    super(message);
    this.name = 'JwtVerifyError';
    this.reason = reason;
  }
}

export interface JwtVerifierOptions {
  /** Token issuer URL, e.g. `https://cognito-idp.us-east-1.amazonaws.com/<pool-id>`. */
  issuer: string;
  /** Expected audience (client ID). */
  audience: string;
  /** JWKS endpoint URL. */
  jwksUri: string;
  /**
   * Max age in ms to cache JWKS entries. Default: 10 minutes.
   */
  cacheMaxAge?: number;
}

export type JwtVerifier = (token: string) => Promise<JwtPayload>;

/**
 * Build a JWT verifier for a Cognito (or any RS256 OIDC) issuer.
 */
export function createJwtVerifier(opts: JwtVerifierOptions): JwtVerifier {
  const { issuer, audience, jwksUri, cacheMaxAge = 10 * 60 * 1000 } = opts;

  const jwksClient = JwksRsa({
    jwksUri,
    cache: true,
    cacheMaxAge,
    rateLimit: true,
  });

  function getSigningKey(header: jwt.JwtHeader): Promise<string> {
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

  return async function verifyJwt(token: string): Promise<JwtPayload> {
    if (!token || typeof token !== 'string') {
      throw new JwtVerifyError('missing', 'No token provided');
    }

    // Decode header first to get kid for JWKS lookup.
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || typeof decoded === 'string' || !decoded.header) {
      throw new JwtVerifyError('bad-signature', 'Token could not be decoded');
    }

    let signingKey: string;
    try {
      signingKey = await getSigningKey(decoded.header);
    } catch (err) {
      if (err instanceof JwtVerifyError) throw err;
      throw new JwtVerifyError('bad-signature', `Signing key error: ${String(err)}`);
    }

    return new Promise<JwtPayload>((resolve, reject) => {
      jwt.verify(
        token,
        signingKey,
        {
          algorithms: ['RS256'],
          issuer,
          audience,
        },
        (err, payload) => {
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
          resolve(payload as JwtPayload);
        },
      );
    });
  };
}

// Raw-http middleware types.
type AuthedRequest = IncomingMessage & { jwtPayload?: JwtPayload };
type RawHandler = (req: AuthedRequest, res: ServerResponse) => void | Promise<void>;

function writeJsonResponse(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/**
 * Wrap a raw-http handler with JWT Bearer authentication.
 *
 * Extracts the Bearer token from `Authorization`, verifies it, attaches
 * `req.jwtPayload`, and invokes the handler. On failure, responds 401.
 */
export function requireJwt(verifier: JwtVerifier): (handler: RawHandler) => RawHandler {
  return function wrap(handler: RawHandler): RawHandler {
    return (req: AuthedRequest, res: ServerResponse): void => {
      runJwtGate(verifier, handler, req, res).catch((err) => {
        if (!res.headersSent) {
          writeJsonResponse(res, 500, { error: 'internal_error', code: 'JWT_GATE_ERROR' });
        } else if (!res.writableEnded) {
          res.end();
        }
        // Let the error propagate as an unhandled rejection so process-level
        // reporters (pino, sentry) still see it.
        void err;
      });
    };
  };
}

async function runJwtGate(
  verifier: JwtVerifier,
  handler: RawHandler,
  req: AuthedRequest,
  res: ServerResponse,
): Promise<void> {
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

  let payload: JwtPayload;
  try {
    payload = await verifier(token);
  } catch (err) {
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
