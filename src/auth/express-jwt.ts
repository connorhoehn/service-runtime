// src/auth/express-jwt.ts
//
// Express middleware variant of the JWT verifier.
//
// Extracts the Bearer token from `Authorization` (or a custom header),
// verifies it via the injected `JwtVerifier`, and attaches the decoded
// payload to `req.jwt` (default) or `req.user` before calling `next()`.
// On failure responds 401 with `{ error: 'auth_failed', reason }`.

import type { Request, Response, NextFunction } from 'express';
import { JwtVerifyError } from './verify-jwt';
import type { JwtVerifier, JwtPayload } from './verify-jwt';

export interface RequireJwtExpressOptions {
  /**
   * Raw header name to extract the bearer token from (case-insensitive).
   * Default: 'authorization'.
   */
  headerName?: string;
  /**
   * Audience claim to validate. Not currently used by this shim — pass
   * audience validation inside the `JwtVerifier` itself.
   */
  audienceClaim?: string;
  /**
   * Which property on `req` to attach the decoded payload to.
   * Default: 'req.jwt'.
   */
  setUserOn?: 'req.user' | 'req.jwt';
}

/**
 * Express middleware that verifies a Bearer JWT using the given verifier.
 *
 * Attaches the decoded payload to `req.jwt` (or `req.user` if opted-in)
 * and calls `next()`. Responds 401 on missing or invalid tokens.
 */
export function requireJwtExpress(
  verifier: JwtVerifier,
  opts?: RequireJwtExpressOptions,
): (req: Request, res: Response, next: NextFunction) => void {
  const headerName = (opts?.headerName ?? 'authorization').toLowerCase();
  const prop = opts?.setUserOn === 'req.user' ? 'user' : 'jwt';

  return function jwtExpressMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    void runExpressJwtGate(verifier, headerName, prop, req, res, next);
  };
}

async function runExpressJwtGate(
  verifier: JwtVerifier,
  headerName: string,
  prop: string,
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers[headerName];
  const headerValue = Array.isArray(header) ? header[0] : header;
  const token =
    typeof headerValue === 'string'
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

  let payload: JwtPayload;
  try {
    payload = await verifier(token as string);
  } catch (e) {
    const reason =
      e instanceof JwtVerifyError ? e.reason : 'bad-signature';
    res.status(401).json({ error: 'auth_failed', reason });
    return;
  }

  (req as unknown as Record<string, unknown>)[prop] = payload;
  next();
}
