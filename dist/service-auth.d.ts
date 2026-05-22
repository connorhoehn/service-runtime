/**
 * Service-to-service auth envelope (HMAC-SHA256, v1).
 *
 * Wire format:  v1.<serviceId>.<unixTsSec>.<base64url(HMAC-SHA256(secret, "<serviceId>.<unixTsSec>.<payloadString>"))>
 *
 * - Version-prefixed ("v1.") so future formats (e.g. asymmetric "ed25519.") can
 *   coexist behind a single header and verifiers can fail fast on unknown versions.
 * - HMAC-SHA256 over the canonical string ties signature to (caller identity,
 *   wall-clock, payload). Timestamp is INSIDE the MAC input, not just appended,
 *   so replay or skew attacks can't be combined with payload tampering.
 * - Payload is canonicalised (sorted-keys JSON for objects, raw string otherwise)
 *   so two structurally-equal bodies sign identically. Otherwise innocent
 *   key-order changes would break verification.
 *
 * HMAC over JWT: HMAC is ~80 bytes on the wire vs JWT's ~200, requires no JOSE
 * header parsing, no `alg: none` foot-gun, and we own the clock-skew/ttl knobs
 * directly instead of relying on `exp`/`nbf` semantics across libraries.
 *
 * Key rotation: verifier accepts `secret: string | string[]`. During rotation
 * the receiver lists [newSecret, oldSecret]; signers swap to newSecret on a
 * staggered deploy. Once all signers are on newSecret, oldSecret is dropped on
 * the next deploy. No downtime, no coordinated cutover.
 *
 * Asymmetric future: swap MAC for Ed25519 sign/verify; signers hold private key,
 * verifiers fetch public keys (keyed by serviceId) from event-catalog. Wire
 * format becomes "ed25519.<serviceId>.<keyId>.<ts>.<base64url(sig)>".
 */
/**
 * HTTP header carrying the HMAC-SHA256 service-auth signature envelope.
 * Value format: `v1.<serviceId>.<unixTsSec>.<base64url-mac>`.
 * Set by http-bridge (sender) and read by worker-router (receiver).
 */
export declare const SERVICE_AUTH_HEADER: "X-Service-Auth";
/**
 * HTTP header for request correlation / distributed-tracing.
 * Callers may propagate an externally-generated trace ID; receivers echo it
 * in log fields and response headers.
 */
export declare const CORRELATION_ID_HEADER: "x-correlation-id";
export interface SignOptions {
    secret: string;
    serviceId: string;
    ttlSec?: number;
}
export interface VerifyOptions {
    secret: string | string[];
    allowedServices: string[];
    /**
     * The payload the caller signed. The receiver MUST supply this — we
     * re-canonicalise it here so a malicious caller can't slip a non-canonical
     * body past a permissive parser.
     */
    payload: string | object;
    ttlSec?: number;
    toleranceSec?: number;
    nowMs?: number;
}
export type VerifyResult = {
    ok: true;
    serviceId: string;
} | {
    ok: false;
    reason: 'malformed' | 'stale' | 'future-skew' | 'unknown-service' | 'bad-signature';
};
/**
 * Canonicalise the signed payload. Objects → sorted-key JSON; strings pass
 * through. Circular references and non-plain objects throw immediately with a
 * clear message — caller bug, not silent corruption.
 */
declare function canonicalise(payload: string | object): string;
declare function base64url(buf: Buffer): string;
declare function base64urlDecode(s: string): Buffer | null;
/**
 * Build a signed header value. Caller passes the same payload to the receiver
 * (e.g. as the HTTP body / WS frame body); receiver re-canonicalises and verifies.
 */
export declare function signEnvelope(payload: string | object, opts: SignOptions): string;
/**
 * Verify a header value against the same payload the caller signed.
 * Receiver MUST supply the payload (string or object) — we re-canonicalise
 * here so callers can't trick us with a non-canonical body.
 */
export declare function verifyEnvelope(headerValue: string, opts: VerifyOptions): VerifyResult;
export declare const __internal: {
    canonicalise: typeof canonicalise;
    base64url: typeof base64url;
    base64urlDecode: typeof base64urlDecode;
};
export {};
//# sourceMappingURL=service-auth.d.ts.map