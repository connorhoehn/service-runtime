"use strict";
// src/auth/require-service-auth-raw-http.ts
//
// Raw-http (no Express) HMAC service-auth gate for services that use the bare
// `http.IncomingMessage` / `http.ServerResponse` idiom (today: the realtime
// gateway's /internal and /api surfaces).
//
// Since 0.7.0 the gate verifies the request-bound envelope from
// `verifyServiceRequest`: the MAC covers the HTTP method, the exact
// path-and-query, the body and an audience naming this receiver, so a
// captured header cannot be replayed against another route or another
// service that shares the secret.
//
// Posture:
//   - no secret configured                       → 503 AUTH_NOT_CONFIGURED,
//     whatever NODE_ENV says, unless SERVICE_AUTH_DISABLED=true (or
//     `disabled: true`) is set explicitly; even then production refuses.
//   - body larger than `maxBytes`                → 413, before verification
//   - missing or invalid header                  → 401 { error: 'SERVICE_AUTH_INVALID' };
//     the reason goes to `logger.debug` only
//   - mutating method whose header was seen before inside the replay window
//                                                → 401 (same generic body)
//   - good header                                → handler invoked with req.serviceContext
//
// Configuration errors (secret shorter than 32 bytes, missing audience) throw
// when the gate is constructed, never per request.
Object.defineProperty(exports, "__esModule", { value: true });
exports.__internal = void 0;
exports.requireServiceAuthRawHttp = requireServiceAuthRawHttp;
const service_auth_1 = require("../service-auth");
const http_service_auth_1 = require("../http-service-auth");
const read_json_body_1 = require("../http-raw/read-json-body");
const errors_1 = require("../http-raw/errors");
const DEFAULT_ALLOWED = ['orchestrator'];
const MIN_SECRET_BYTES = 32;
const DEFAULT_TTL_SEC = 60;
const DEFAULT_TOLERANCE_SEC = 10;
const DEFAULT_TIMEOUT_MS = 30_000;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_REPLAY_ENTRIES = 100_000;
const INVALID_BODY = { error: 'SERVICE_AUTH_INVALID' };
// ---------------------------------------------------------------------------
// Process-wide state. Module-level on purpose: callers that build the gate per
// request (to pick up live env changes) must still share one replay cache and
// one set of deprecation warnings.
// ---------------------------------------------------------------------------
/** header value → epoch ms after which it may be forgotten. */
const seenHeaders = new Map();
const legacyWarned = new Set();
function pruneSeen(nowMs) {
    for (const [key, expiresAt] of seenHeaders) {
        if (expiresAt <= nowMs)
            seenHeaders.delete(key);
    }
}
/** Records the header; false when it was already present and unexpired. */
function claimHeader(header, nowMs, keepUntilMs) {
    const existing = seenHeaders.get(header);
    if (existing !== undefined && existing > nowMs)
        return false;
    if (seenHeaders.size >= MAX_REPLAY_ENTRIES) {
        pruneSeen(nowMs);
        if (seenHeaders.size >= MAX_REPLAY_ENTRIES)
            return 'full';
    }
    seenHeaders.set(header, keepUntilMs);
    return true;
}
/** Test-only hooks; not exported from the package barrels. */
exports.__internal = {
    resetForTests() {
        seenHeaders.clear();
        legacyWarned.clear();
    },
};
function normaliseSecrets(value, label) {
    if (value === undefined)
        return [];
    const list = Array.isArray(value) ? value : [value];
    // A lone whitespace-only string is "unset" (an empty env var); anything else
    // that is present must be a real secret.
    if (!Array.isArray(value) && (typeof value !== 'string' || !value.trim()))
        return [];
    if (list.length === 0) {
        throw new Error(`requireServiceAuthRawHttp: ${label} must not be an empty array`);
    }
    for (const s of list) {
        if (typeof s !== 'string' || Buffer.byteLength(s.trim(), 'utf8') < MIN_SECRET_BYTES) {
            throw new Error(`requireServiceAuthRawHttp: ${label} must be at least ${MIN_SECRET_BYTES} bytes ` +
                '(generate one with `openssl rand -base64 48`)');
        }
    }
    return list.map((s) => s.trim());
}
function buildConfig(opts) {
    const shared = normaliseSecrets(opts.secret, 'secret');
    const perService = new Map();
    for (const [serviceId, value] of Object.entries(opts.serviceSecrets ?? {})) {
        if (!serviceId.trim() || serviceId.includes('.')) {
            throw new Error('requireServiceAuthRawHttp: serviceSecrets keys must be non-empty service ids without "."');
        }
        const secrets = normaliseSecrets(value, `serviceSecrets["${serviceId}"]`);
        if (secrets.length === 0) {
            throw new Error(`requireServiceAuthRawHttp: serviceSecrets["${serviceId}"] is empty`);
        }
        perService.set(serviceId, secrets);
    }
    const configured = shared.length > 0 || perService.size > 0;
    const audience = (opts.audience ?? '').trim();
    if (configured && !audience) {
        throw new Error('requireServiceAuthRawHttp: audience is required when a secret is configured');
    }
    const allowedServices = opts.allowedServices && opts.allowedServices.length > 0
        ? [...opts.allowedServices]
        : [...new Set([...DEFAULT_ALLOWED, ...perService.keys()])];
    return { configured, shared, perService, allowedServices, audience };
}
// ---------------------------------------------------------------------------
// Gate
// ---------------------------------------------------------------------------
function writeJson(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}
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
function requireServiceAuthRawHttp(handler, opts = {}) {
    if (typeof handler !== 'function') {
        throw new Error('requireServiceAuthRawHttp: handler must be a function');
    }
    const config = buildConfig(opts);
    const disabled = opts.disabled ?? process.env.SERVICE_AUTH_DISABLED === 'true';
    const nodeEnv = 'nodeEnv' in opts ? opts.nodeEnv : process.env.NODE_ENV;
    return (req, res) => {
        // A handler that throws is caught inside `invokeHandler`; this final catch
        // keeps a bug in the pipeline itself from escaping as an unhandled rejection.
        runGate(handler, req, res, opts, config, disabled, nodeEnv).catch((err) => {
            opts.logger?.error?.('[service-auth] gate pipeline error', {
                error: err instanceof Error ? err.message : String(err),
            });
            if (!res.headersSent) {
                writeJson(res, 500, { error: 'internal_error', code: 'AUTH_PIPELINE_ERROR' });
            }
            else if (!res.writableEnded) {
                res.end();
            }
        });
    };
}
function pathOnly(url) {
    return (url ?? '').split('?')[0];
}
async function runGate(handler, req, res, opts, config, disabled, nodeEnv) {
    const logger = opts.logger;
    if (!config.configured) {
        if (disabled && nodeEnv !== 'production') {
            logger?.warn?.('[service-auth] SERVICE_AUTH_DISABLED=true and no secret — allowing request through unauthenticated', {
                path: pathOnly(req.url),
            });
            await invokeHandler(handler, req, res);
            return;
        }
        logger?.error?.(disabled
            ? '[service-auth] SERVICE_AUTH_DISABLED is refused in production — failing closed'
            : '[service-auth] no service-auth secret configured — failing closed (set SERVICE_AUTH_DISABLED=true for local development only)');
        writeJson(res, 503, {
            error: 'service_unavailable',
            code: 'AUTH_NOT_CONFIGURED',
            message: 'service auth is not configured',
        });
        return;
    }
    const refuse = (reason) => {
        logger?.debug?.('[service-auth] verification failed', {
            reason,
            method: req.method,
            path: pathOnly(req.url),
        });
        writeJson(res, 401, INVALID_BODY);
    };
    const header = req.headers[service_auth_1.SERVICE_AUTH_HEADER.toLowerCase()];
    const headerValue = Array.isArray(header) ? header[0] : header;
    if (!headerValue) {
        refuse('missing-header');
        return;
    }
    // Body: capped before any signature work.
    const maxBytes = opts.maxBytes ?? read_json_body_1.DEFAULT_MAX_BYTES;
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let body;
    try {
        body = opts.readBody
            ? await opts.readBody(req, { maxBytes, timeoutMs })
            : (await (0, read_json_body_1.readRawBody)(req, { maxBytes, timeoutMs })).toString('utf8');
        if (Buffer.byteLength(body, 'utf8') > maxBytes)
            throw new errors_1.JsonBodyTooLargeError(maxBytes);
    }
    catch (err) {
        if (err instanceof errors_1.JsonBodyTooLargeError) {
            writeJson(res, 413, { error: 'payload_too_large', code: 'BODY_TOO_LARGE' });
            return;
        }
        if (err instanceof errors_1.JsonBodyTimeoutError) {
            writeJson(res, 408, { error: 'request_timeout', code: 'BODY_READ_TIMEOUT' });
            return;
        }
        logger?.warn?.('[service-auth] failed to read request body for signature', {
            error: err instanceof Error ? err.message : String(err),
        });
        writeJson(res, 400, { error: 'bad_request', code: 'BODY_READ_FAILED' });
        return;
    }
    // Pick the secrets for the service the header claims to be. The verifier
    // re-checks the format and the allow-list; this only selects keys.
    const claimed = headerValue.split('.')[1] ?? '';
    const secrets = config.perService.get(claimed) ?? config.shared;
    if (!config.allowedServices.includes(claimed) || secrets.length === 0) {
        refuse('unknown-service');
        return;
    }
    const ttlSec = opts.ttlSec ?? DEFAULT_TTL_SEC;
    const toleranceSec = opts.toleranceSec ?? DEFAULT_TOLERANCE_SEC;
    const nowMs = opts.nowMs ?? Date.now();
    const common = {
        secret: secrets,
        allowedServices: config.allowedServices,
        ttlSec,
        toleranceSec,
        nowMs,
    };
    const method = (req.method ?? '').toUpperCase();
    let verdict;
    try {
        verdict = (0, http_service_auth_1.verifyServiceRequest)(headerValue, { method, target: req.url ?? '', body }, { ...common, audience: config.audience });
    }
    catch {
        // Unusable method or request target (e.g. absolute-form): cannot match a signature.
        verdict = { ok: false, reason: 'malformed' };
    }
    let binding = 'request';
    if (!verdict.ok && opts.legacyBodyOnly) {
        const legacy = (0, service_auth_1.verifyEnvelope)(headerValue, { ...common, payload: body });
        if (legacy.ok) {
            verdict = legacy;
            binding = 'legacy-body';
            if (!legacyWarned.has(legacy.serviceId)) {
                legacyWarned.add(legacy.serviceId);
                (logger?.warn ?? console.warn)('[service-auth] DEPRECATED: accepted a body-only service-auth envelope; ' +
                    'switch the caller to signServiceRequest before legacyBodyOnly is removed', { service: legacy.serviceId, audience: config.audience });
            }
        }
    }
    if (!verdict.ok) {
        refuse(verdict.reason);
        return;
    }
    // `v1.<svc>.<unixSec>.<mac>` — format already validated by the verifier.
    const signedAtSec = Number(headerValue.split('.')[2]);
    const replayWindowSec = opts.replayWindowSec ?? ttlSec;
    if (replayWindowSec > 0 && MUTATING_METHODS.has(method)) {
        // Never forget a header before its signature would stop verifying.
        const keepUntilMs = Math.max(nowMs + replayWindowSec * 1000, (signedAtSec + ttlSec + 1) * 1000);
        const claim = claimHeader(headerValue, nowMs, keepUntilMs);
        if (claim === 'full') {
            logger?.error?.('[service-auth] replay cache full — refusing mutating request');
            writeJson(res, 503, { error: 'service_unavailable', code: 'REPLAY_CACHE_FULL' });
            return;
        }
        if (!claim) {
            refuse('replayed');
            return;
        }
    }
    // Best-effort JSON parse for caller convenience; a non-JSON body is fine.
    const contentType = (req.headers['content-type'] ?? '').toString().toLowerCase();
    let parsedBody;
    if (body.length > 0 && contentType.includes('application/json')) {
        try {
            parsedBody = JSON.parse(body);
        }
        catch {
            // leave undefined
        }
    }
    req.serviceContext = {
        service: verdict.serviceId,
        signedAt: signedAtSec * 1000,
        binding,
        ...(parsedBody !== undefined ? { body: parsedBody } : {}),
    };
    await invokeHandler(handler, req, res);
}
async function invokeHandler(handler, req, res) {
    // Bare http.createServer callers have no Express-style 500 fallback, so the
    // wrapper terminates the response, then rethrows for process-level reporters.
    try {
        await handler(req, res);
    }
    catch (err) {
        if (!res.headersSent) {
            writeJson(res, 500, { error: 'internal_error', code: 'HANDLER_THREW' });
        }
        else if (!res.writableEnded) {
            res.end();
        }
        throw err;
    }
}
//# sourceMappingURL=require-service-auth-raw-http.js.map