import type { Request, Response, NextFunction } from 'express';
import type { JwtVerifier } from './verify-jwt';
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
export declare function requireJwtExpress(verifier: JwtVerifier, opts?: RequireJwtExpressOptions): (req: Request, res: Response, next: NextFunction) => void;
//# sourceMappingURL=express-jwt.d.ts.map