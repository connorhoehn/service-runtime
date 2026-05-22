"use strict";
// src/http-raw/write-json.ts
//
// Tiny helpers to write JSON responses on a raw `http.ServerResponse` without
// pulling in Express. Companion to `requireServiceAuthRawHttp` (v0.1.28).
//
// Lifted because ~30+ inline `res.writeHead(...); res.end(JSON.stringify(...))`
// call sites exist across raw-http consumers (gateway api-routes.ts ~23 sites,
// MNS HttpServer.ts ~7 sites, plus stragglers in gateway/server.ts,
// observability/postmortem.ts, MNS antientropy). Same posture as the auth
// lift: keep the canonical helper next to the only other raw-http helper this
// package owns.
//
// Behavior contract:
//   - sets Content-Type to application/json; charset=utf-8 if not provided
//   - merges caller-supplied headers (caller wins on Content-Type)
//   - idempotent on res.writableEnded → silent no-op (safe to call from a
//     catch-all error path that may run after the handler already responded)
//
// No new deps; pure stdlib.
Object.defineProperty(exports, "__esModule", { value: true });
exports.writeJson = writeJson;
exports.writeError = writeError;
const DEFAULT_CONTENT_TYPE = 'application/json; charset=utf-8';
/**
 * Write a JSON response with `statusCode` + optional headers. Sets
 * `Content-Type: application/json; charset=utf-8` unless the caller passes
 * their own. Idempotent: silent no-op if `res.writableEnded`.
 */
function writeJson(res, statusCode, body, opts = {}) {
    if (res.writableEnded)
        return;
    // Build the header dict with our default first, so a caller-supplied
    // Content-Type overrides cleanly via Object.assign order.
    const headers = { 'Content-Type': DEFAULT_CONTENT_TYPE };
    if (opts.headers)
        Object.assign(headers, opts.headers);
    // JSON.stringify can throw (circular ref, BigInt). Let it propagate — the
    // caller's catch / writableEnded short-circuit on the next call covers it.
    const payload = JSON.stringify(body);
    res.writeHead(statusCode, headers);
    res.end(payload);
}
/**
 * Convenience around `writeJson` for the common `{ error, code?, details? }`
 * shape. Equivalent to:
 *
 *   writeJson(res, status, { error, ...(code && { code }), ...(details !== undefined && { details }) }, { headers })
 *
 * but spelled out so call sites stay readable.
 */
function writeError(res, statusCode, error, opts = {}) {
    const body = { error };
    if (opts.code !== undefined)
        body.code = opts.code;
    if (opts.details !== undefined)
        body.details = opts.details;
    const writeOpts = {};
    if (opts.headers !== undefined)
        writeOpts.headers = opts.headers;
    writeJson(res, statusCode, body, writeOpts);
}
//# sourceMappingURL=write-json.js.map