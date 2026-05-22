import type { IncomingMessage, ServerResponse } from 'http';
export interface ServiceContext {
    /** Verified service ID from the auth envelope. */
    service: string;
    /** Epoch milliseconds when the envelope was signed. */
    signedAt: number;
    /** Parsed JSON body when Content-Type was application/json; otherwise undefined. */
    body?: unknown;
}
export interface RequireServiceAuthRawHttpOptions {
    /** Shared HMAC secret. Typically `process.env.SERVICE_AUTH_SECRET`. */
    secret?: string;
    /**
     * Allow-list of service IDs the gate will accept. Empty/undefined means the
     * default ['orchestrator', 'oncall-cli'] is used — matches the gateway's
     * original behavior so this is a behavior-preserving lift, not a posture
     * change.
     */
    allowedServices?: string[];
    /** Logger for posture warnings and verification failures. */
    logger?: {
        warn: (...args: unknown[]) => void;
        error: (...args: unknown[]) => void;
        info?: (...args: unknown[]) => void;
    };
    /** Override for tests; defaults to `process.env.NODE_ENV`. */
    nodeEnv?: string;
    /** Override clock (tests). */
    nowMs?: number;
    /** Inject a body reader (tests). Default reads the raw request stream. */
    readBody?: (req: IncomingMessage) => Promise<string>;
}
type AuthedRequest = IncomingMessage & {
    serviceContext?: ServiceContext;
};
type Handler = (req: AuthedRequest, res: ServerResponse) => void | Promise<void>;
/**
 * Wrap a raw-http handler in a service-auth gate.
 *
 * Returns a `(req, res) => void` function suitable for any
 * `http.createServer((req, res) => ...)` style server. The wrapper:
 *
 *   1. Applies the posture matrix (above) to decide accept / 503 / 401.
 *   2. On accept, reads + (when JSON) parses the body, attaches
 *      `{ service, signedAt, body? }` to `req.serviceContext`, and invokes
 *      the underlying handler.
 *   3. On reject, writes the appropriate JSON error response and does NOT
 *      invoke the handler.
 *
 * Errors thrown from the handler are NOT swallowed — they propagate up to the
 * `http.Server` 'error' event the same way an un-wrapped handler would, so
 * existing crash-reporting / process-level error handling stays intact.
 */
export declare function requireServiceAuthRawHttp(handler: Handler, opts?: RequireServiceAuthRawHttpOptions): (req: IncomingMessage, res: ServerResponse) => void;
export {};
//# sourceMappingURL=require-service-auth-raw-http.d.ts.map