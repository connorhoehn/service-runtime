"use strict";
// src/http-raw/read-json-body.ts
//
// Bounded JSON body reader for raw `http.IncomingMessage`. Companion to
// `writeJson` / `writeError` (this directory) and `requireServiceAuthRawHttp`
// (v0.1.28). Three guards every raw-http consumer needs but few re-derive
// consistently:
//
//   1. Size cap — refuse to buffer more than `maxBytes` (default 1MB) so a
//      malicious or runaway client can't OOM the process by streaming
//      gigabytes. Defaults to 1MB to match common reverse-proxy body limits.
//   2. Timeout  — bail out if the client opens the request and dribbles bytes
//      forever. Default 30s, mirrors Node's default socket idle timeout.
//   3. Parse    — throw a typed error (not bare SyntaxError) so the caller can
//      `instanceof JsonBodyParseError` without string-matching `.message`.
//
// Returns `unknown` so the caller is forced to narrow (Zod, ts-pattern, manual
// shape check). Empty body → returns `null` (NOT undefined) — the documented
// JSON spelling of "no payload" and avoids the JSON.parse('') SyntaxError.
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MAX_BYTES = void 0;
exports.readRawBody = readRawBody;
exports.readJsonBody = readJsonBody;
const errors_1 = require("./errors");
exports.DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
/**
 * Drain `req` into a Buffer, refusing to hold more than `maxBytes` (default
 * 1MB) and giving up after `timeoutMs` (default 30s). Shared by
 * `readJsonBody` and the service-auth gate, which must cap the body before
 * it verifies a signature over it.
 *
 * Rejects with `JsonBodyTooLargeError` / `JsonBodyTimeoutError` (the names
 * predate this helper) or the stream's own error.
 */
function readRawBody(req, opts = {}) {
    const maxBytes = opts.maxBytes ?? exports.DEFAULT_MAX_BYTES;
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        let settled = false;
        const cleanup = () => {
            clearTimeout(timer);
            req.removeListener('data', onData);
            req.removeListener('end', onEnd);
            req.removeListener('error', onError);
        };
        const settle = (fn) => {
            if (settled)
                return;
            settled = true;
            cleanup();
            fn();
        };
        const onData = (chunk) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += buf.length;
            if (total > maxBytes) {
                settle(() => reject(new errors_1.JsonBodyTooLargeError(maxBytes)));
                return;
            }
            chunks.push(buf);
        };
        const onEnd = () => {
            settle(() => resolve(Buffer.concat(chunks)));
        };
        const onError = (err) => {
            settle(() => reject(err));
        };
        const timer = setTimeout(() => {
            settle(() => reject(new errors_1.JsonBodyTimeoutError(timeoutMs)));
        }, timeoutMs);
        // Don't keep the event loop alive purely waiting on this timer — the
        // process may want to exit while a slow client is mid-request.
        if (typeof timer.unref === 'function')
            timer.unref();
        req.on('data', onData);
        req.on('end', onEnd);
        req.on('error', onError);
    });
}
/**
 * Drain `req`, parse the buffered bytes as JSON, and return the result.
 * Caller-facing errors (size cap / parse failure / timeout) are surfaced as
 * typed errors so callers can branch on the specific failure without
 * string-matching.
 *
 * Empty body → returns `null` (JSON convention; avoids `JSON.parse('')`).
 *
 * The reader detaches all listeners and clears the timer on every exit path
 * so it can be safely used in a per-request hot path without leaking
 * listeners on the underlying socket.
 */
async function readJsonBody(req, opts = {}) {
    const raw = (await readRawBody(req, opts)).toString('utf8');
    if (raw.length === 0)
        return null;
    try {
        return JSON.parse(raw);
    }
    catch (err) {
        throw new errors_1.JsonBodyParseError(err instanceof Error ? err.message : 'invalid JSON body', err);
    }
}
//# sourceMappingURL=read-json-body.js.map