"use strict";
/**
 * AsyncLocalStorage-based request context.
 *
 * Carries correlationId, traceId, userId, and other per-request metadata
 * across the entire request lifetime without threading them as parameters.
 *
 * Usage (Express):
 *   app.use(requestContextMiddleware());
 *   // later, anywhere in the call stack:
 *   const id = getCorrelationId(); // 'abc-123'
 *
 * Usage (raw http):
 *   const handler = withRequestContextRawHttp(myHandler);
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCurrentRequestContext = getCurrentRequestContext;
exports.runWithRequestContext = runWithRequestContext;
exports.getCorrelationId = getCorrelationId;
exports.getUserId = getUserId;
exports.requestContextMiddleware = requestContextMiddleware;
exports.withRequestContextRawHttp = withRequestContextRawHttp;
const async_hooks_1 = require("async_hooks");
const als = new async_hooks_1.AsyncLocalStorage();
// ---------------------------------------------------------------------------
// Core API
// ---------------------------------------------------------------------------
function getCurrentRequestContext() {
    return als.getStore();
}
function runWithRequestContext(ctx, fn) {
    return als.run(ctx, fn);
}
// ---------------------------------------------------------------------------
// Convenience accessors
// ---------------------------------------------------------------------------
function getCorrelationId() {
    return als.getStore()?.correlationId;
}
function getUserId() {
    return als.getStore()?.userId;
}
function requestContextMiddleware(opts) {
    return (req, res, next) => {
        const header = opts?.correlationHeader ?? 'x-correlation-id';
        const correlationId = req.headers[header] ??
            (opts?.generateId ? opts.generateId() : crypto.randomUUID());
        const ctx = {
            correlationId,
            startedAt: Date.now(),
            metadata: new Map(),
        };
        // Echo the correlation ID back to the caller.
        res.setHeader(opts?.correlationHeader ?? 'X-Correlation-ID', correlationId);
        runWithRequestContext(ctx, () => next());
    };
}
function withRequestContextRawHttp(handler, opts) {
    return async (req, res) => {
        const header = opts?.correlationHeader ?? 'x-correlation-id';
        const correlationId = req.headers?.[header] ??
            (opts?.generateId ? opts.generateId() : crypto.randomUUID());
        const ctx = {
            correlationId,
            startedAt: Date.now(),
            metadata: new Map(),
        };
        res.setHeader(opts?.correlationHeader ?? 'X-Correlation-ID', correlationId);
        return runWithRequestContext(ctx, () => handler(req, res));
    };
}
//# sourceMappingURL=request-context.js.map