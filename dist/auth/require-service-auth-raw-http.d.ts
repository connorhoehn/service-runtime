import type { IncomingMessage, ServerResponse } from 'http';
export interface ServiceContext {
    /** Verified service ID from the auth envelope. */
    service: string;
    /** Epoch milliseconds when the envelope was signed. */
    signedAt: number;
    /** Parsed JSON body when Content-Type was application/json; otherwise undefined. */
    body?: unknown;
    /**
     * What the signature covered: `'request'` for the request-bound envelope,
     * `'legacy-body'` for a body-only envelope accepted under `legacyBodyOnly`.
     */
    binding: 'request' | 'legacy-body';
}
export interface RequireServiceAuthRawHttpOptions {
    /**
     * Shared HMAC secret, or a rotation list `[new, old]`. Used for every
     * allowed service that has no entry in `serviceSecrets`. Each secret must
     * be at least 32 bytes.
     */
    secret?: string | string[];
    /**
     * Per-service secrets: serviceId → secret or rotation list. A service listed
     * here is verified against its own secret only, never the shared one, so
     * holding one service's secret does not let a caller present as another.
     */
    serviceSecrets?: Record<string, string | string[]>;
    /**
     * The audience this receiver accepts, e.g. `'realtime-gateway'`. Signers
     * pass the same string to `signServiceRequest`. Required whenever a secret
     * is configured.
     */
    audience?: string;
    /**
     * Allow-list of service IDs. When empty/undefined: `['orchestrator']` plus
     * every key of `serviceSecrets`. `oncall-cli` is no longer a default; list
     * it here explicitly if an operator CLI really calls this receiver.
     */
    allowedServices?: string[];
    /**
     * Also accept the pre-0.7 body-only envelope (`signEnvelope(body, …)`).
     * Migration aid for one release: logs a deprecation line once per process
     * for each service that still sends it. Removed in the next minor.
     */
    legacyBodyOnly?: boolean;
    /** Body size cap in bytes, applied before verification. Default 1 MiB. */
    maxBytes?: number;
    /** Body read timeout in ms. Default 30 000. */
    timeoutMs?: number;
    /** Signature lifetime. Default 60 s (the `verifyServiceRequest` default). */
    ttlSec?: number;
    /** Tolerated future clock skew. Default 10 s. */
    toleranceSec?: number;
    /**
     * How long a header seen on POST/PUT/PATCH/DELETE is remembered and refused
     * on a second use. Default: `ttlSec`. Entries are always kept at least until
     * the signature itself expires. `0` turns the cache off. The cache is
     * in-memory and process-wide: it does not span replicas.
     */
    replayWindowSec?: number;
    /**
     * Explicit insecure development mode: with no secret configured, pass
     * requests through unauthenticated instead of answering 503. Defaults to
     * `process.env.SERVICE_AUTH_DISABLED === 'true'`. Refused when NODE_ENV is
     * `production`. Has no effect when a secret is configured.
     */
    disabled?: boolean;
    /** Logger. Verification failure reasons go to `debug` only. */
    logger?: {
        warn: (...args: unknown[]) => void;
        error: (...args: unknown[]) => void;
        info?: (...args: unknown[]) => void;
        debug?: (...args: unknown[]) => void;
    };
    /**
     * Defaults to `process.env.NODE_ENV`. Since 0.7.0 it only decides whether
     * `disabled` may take effect; it never opens the gate.
     */
    nodeEnv?: string;
    /** Override clock (tests). */
    nowMs?: number;
    /**
     * Inject a body reader (tests). The default is the capped `readRawBody`.
     * Whatever it returns is still held to `maxBytes`.
     */
    readBody?: (req: IncomingMessage, limits: {
        maxBytes: number;
        timeoutMs: number;
    }) => Promise<string>;
}
type AuthedRequest = IncomingMessage & {
    serviceContext?: ServiceContext;
};
type Handler = (req: AuthedRequest, res: ServerResponse) => void | Promise<void>;
/** Test-only hooks; not exported from the package barrels. */
export declare const __internal: {
    resetForTests(): void;
};
/**
 * Wrap a raw-http handler in the service-auth gate.
 *
 * Returns a `(req, res) => void` function suitable for any
 * `http.createServer((req, res) => ...)` style server. On accept it attaches
 * `{ service, signedAt, binding, body? }` to `req.serviceContext` and invokes
 * the handler; on reject it writes the JSON error and does not.
 *
 * Throws at construction for a secret shorter than 32 bytes or a configured
 * secret without an `audience`.
 */
export declare function requireServiceAuthRawHttp(handler: Handler, opts?: RequireServiceAuthRawHttpOptions): (req: IncomingMessage, res: ServerResponse) => void;
export {};
//# sourceMappingURL=require-service-auth-raw-http.d.ts.map