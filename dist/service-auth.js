"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.__internal = exports.CORRELATION_ID_HEADER = exports.SERVICE_AUTH_HEADER = void 0;
exports.signEnvelope = signEnvelope;
exports.verifyEnvelope = verifyEnvelope;
const crypto_1 = require("crypto");
// ---------------------------------------------------------------------------
// Wire-protocol header names — export so every consumer uses the same literal.
// ---------------------------------------------------------------------------
/**
 * HTTP header carrying the HMAC-SHA256 service-auth signature envelope.
 * Value format: `v1.<serviceId>.<unixTsSec>.<base64url-mac>`.
 * Set by http-bridge (sender) and read by worker-router (receiver).
 */
exports.SERVICE_AUTH_HEADER = 'X-Service-Auth';
/**
 * HTTP header for request correlation / distributed-tracing.
 * Callers may propagate an externally-generated trace ID; receivers echo it
 * in log fields and response headers.
 */
exports.CORRELATION_ID_HEADER = 'x-correlation-id';
const VERSION = 'v1';
const DEFAULT_TTL_SEC = 300; // 5 min absolute lifetime
const DEFAULT_TOLERANCE_SEC = 30; // tolerated clock skew (past + future)
/**
 * Canonicalise the signed payload. Objects → sorted-key JSON; strings pass
 * through. Circular references and non-plain objects throw immediately with a
 * clear message — caller bug, not silent corruption.
 */
function canonicalise(payload) {
    if (typeof payload === 'string')
        return payload;
    return stableStringify(payload);
}
function stableStringify(value, seen = new Set()) {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value);
    }
    if (seen.has(value)) {
        throw new Error('canonicalise: circular reference detected — convert to a DAG or use JSON-serializable types');
    }
    seen.add(value);
    try {
        if (Array.isArray(value)) {
            return '[' + value.map((v) => stableStringify(v, seen)).join(',') + ']';
        }
        const proto = Object.getPrototypeOf(value);
        if (proto !== null && proto !== Object.prototype) {
            const name = value.constructor?.name ?? 'unknown';
            throw new Error(`canonicalise: non-plain object (${name}) — convert to a plain object or use JSON-serializable types`);
        }
        const keys = Object.keys(value).sort();
        const parts = [];
        for (const k of keys) {
            const v = value[k];
            if (v === undefined)
                continue;
            parts.push(JSON.stringify(k) + ':' + stableStringify(v, seen));
        }
        return '{' + parts.join(',') + '}';
    }
    finally {
        seen.delete(value);
    }
}
function base64url(buf) {
    return buf
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}
function base64urlDecode(s) {
    // base64url chars only; reject anything else early
    if (!/^[A-Za-z0-9_-]+$/.test(s))
        return null;
    const padLen = (4 - (s.length % 4)) % 4;
    const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
    return Buffer.from(padded, 'base64');
}
function macOver(secret, serviceId, tsSec, payloadString) {
    const h = (0, crypto_1.createHmac)('sha256', secret);
    h.update(`${serviceId}.${tsSec}.${payloadString}`);
    return h.digest();
}
/**
 * Build a signed header value. Caller passes the same payload to the receiver
 * (e.g. as the HTTP body / WS frame body); receiver re-canonicalises and verifies.
 */
function signEnvelope(payload, opts) {
    if (!opts || !opts.secret || !opts.serviceId) {
        throw new Error('signEnvelope: secret and serviceId required');
    }
    if (!opts.secret.trim()) {
        throw new Error('signEnvelope: secret must be a non-empty, non-whitespace string');
    }
    if (!opts.serviceId.trim()) {
        throw new Error('signEnvelope: serviceId must be a non-empty, non-whitespace string');
    }
    if (opts.serviceId.includes('.')) {
        throw new Error('signEnvelope: serviceId must not contain "." (wire-format delimiter)');
    }
    if (opts.ttlSec !== undefined && (typeof opts.ttlSec !== 'number' || !Number.isFinite(opts.ttlSec) || opts.ttlSec < 0)) {
        throw new Error('signEnvelope: ttlSec must be a finite non-negative number');
    }
    const tsSec = Math.floor(Date.now() / 1000);
    const payloadString = canonicalise(payload);
    const mac = macOver(opts.secret, opts.serviceId, tsSec, payloadString);
    return `${VERSION}.${opts.serviceId}.${tsSec}.${base64url(mac)}`;
}
/**
 * Verify a header value against the same payload the caller signed.
 * Receiver MUST supply the payload (string or object) — we re-canonicalise
 * here so callers can't trick us with a non-canonical body.
 */
function verifyEnvelope(headerValue, opts) {
    if (!opts) {
        throw new Error('verifyEnvelope: opts is required');
    }
    if (Array.isArray(opts.secret)) {
        if (opts.secret.length === 0) {
            throw new Error('verifyEnvelope: secret must be a non-empty array of non-empty strings');
        }
        for (const sec of opts.secret) {
            if (typeof sec !== 'string' || !sec.trim()) {
                throw new Error('verifyEnvelope: secret must be a non-empty array of non-empty strings');
            }
        }
    }
    else if (typeof opts.secret !== 'string' || !opts.secret.trim()) {
        throw new Error('verifyEnvelope: secret must be a non-empty, non-whitespace string');
    }
    if (!Array.isArray(opts.allowedServices) || opts.allowedServices.length === 0) {
        throw new Error('verifyEnvelope: allowedServices must be a non-empty array of service ids');
    }
    for (const svc of opts.allowedServices) {
        if (typeof svc !== 'string' || !svc.trim()) {
            throw new Error('verifyEnvelope: allowedServices entries must be non-empty strings');
        }
    }
    if (opts.ttlSec !== undefined && (typeof opts.ttlSec !== 'number' || !Number.isFinite(opts.ttlSec) || opts.ttlSec < 0)) {
        throw new Error('verifyEnvelope: ttlSec must be a finite non-negative number');
    }
    if (opts.toleranceSec !== undefined && (typeof opts.toleranceSec !== 'number' || !Number.isFinite(opts.toleranceSec) || opts.toleranceSec < 0)) {
        throw new Error('verifyEnvelope: toleranceSec must be a finite non-negative number');
    }
    if (typeof headerValue !== 'string' || headerValue.length === 0) {
        return { ok: false, reason: 'malformed' };
    }
    const parts = headerValue.split('.');
    if (parts.length !== 4)
        return { ok: false, reason: 'malformed' };
    const [version, serviceId, tsStr, macB64] = parts;
    if (version !== VERSION)
        return { ok: false, reason: 'malformed' };
    if (!serviceId || !tsStr || !macB64)
        return { ok: false, reason: 'malformed' };
    if (!/^\d+$/.test(tsStr))
        return { ok: false, reason: 'malformed' };
    const tsSec = Number(tsStr);
    if (!Number.isFinite(tsSec))
        return { ok: false, reason: 'malformed' };
    const macBuf = base64urlDecode(macB64);
    if (!macBuf || macBuf.length !== 32)
        return { ok: false, reason: 'malformed' };
    // Service-allow-list check BEFORE signature work — cheaper, and avoids
    // burning HMAC compute on garbage callers. Note: allow-list does not
    // protect against an attacker spoofing serviceId, since they'd also
    // need the matching secret to forge a valid MAC.
    if (!opts.allowedServices.includes(serviceId)) {
        return { ok: false, reason: 'unknown-service' };
    }
    const nowMs = opts.nowMs ?? Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const ttlSec = opts.ttlSec ?? DEFAULT_TTL_SEC;
    const toleranceSec = opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC;
    // future-skew check: tsSec > now + tolerance
    if (tsSec > nowSec + toleranceSec) {
        return { ok: false, reason: 'future-skew' };
    }
    // stale check: tsSec < now - ttl (tolerance only forgives future drift,
    // not past — staleness is what guards against replay).
    if (tsSec < nowSec - ttlSec) {
        return { ok: false, reason: 'stale' };
    }
    const payloadString = canonicalise(opts.payload);
    const secrets = Array.isArray(opts.secret) ? opts.secret : [opts.secret];
    for (const sec of secrets) {
        const expected = macOver(sec, serviceId, tsSec, payloadString);
        if (expected.length === macBuf.length && (0, crypto_1.timingSafeEqual)(expected, macBuf)) {
            return { ok: true, serviceId };
        }
    }
    return { ok: false, reason: 'bad-signature' };
}
// Exposed for tests / future call sites that need raw canonicalisation
// (e.g. logging the canonical form for debugging mismatches).
exports.__internal = { canonicalise, base64url, base64urlDecode };
//# sourceMappingURL=service-auth.js.map