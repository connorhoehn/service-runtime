import * as jwt from 'jsonwebtoken';
import type { IncomingMessage, ServerResponse } from 'http';
export type JwtPayload = jwt.JwtPayload;
export type JwtVerifyErrorReason = 'missing' | 'expired' | 'bad-signature' | 'wrong-audience';
export declare class JwtVerifyError extends Error {
    readonly reason: JwtVerifyErrorReason;
    constructor(reason: JwtVerifyErrorReason, message: string);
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
export declare function createJwtVerifier(opts: JwtVerifierOptions): JwtVerifier;
type AuthedRequest = IncomingMessage & {
    jwtPayload?: JwtPayload;
};
type RawHandler = (req: AuthedRequest, res: ServerResponse) => void | Promise<void>;
/**
 * Wrap a raw-http handler with JWT Bearer authentication.
 *
 * Extracts the Bearer token from `Authorization`, verifies it, attaches
 * `req.jwtPayload`, and invokes the handler. On failure, responds 401.
 */
export declare function requireJwt(verifier: JwtVerifier): (handler: RawHandler) => RawHandler;
export {};
//# sourceMappingURL=verify-jwt.d.ts.map