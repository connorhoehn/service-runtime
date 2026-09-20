"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.signServiceRequest = signServiceRequest;
exports.verifyServiceRequest = verifyServiceRequest;
exports.createServiceRequestHeaders = createServiceRequestHeaders;
const service_auth_1 = require("./service-auth");
function payload(request, audience) {
    if (!audience.trim())
        throw new Error('Service request audience is required');
    if (!/^[A-Za-z]+$/.test(request.method))
        throw new Error('Invalid HTTP method');
    if (!request.target.startsWith('/') || /[\s#]/.test(request.target)) {
        throw new Error('Service request target must be an exact origin-form path and query');
    }
    return { protocol: 'service-http-v1', audience, method: request.method.toUpperCase(),
        target: request.target, body: request.body ?? '' };
}
/** Binds the existing HMAC envelope to its destination and HTTP operation. */
function signServiceRequest(request, options) {
    return (0, service_auth_1.signEnvelope)(payload(request, options.audience), options);
}
/** Signatures expire, but are not single-use. Mutation handlers need idempotency. */
function verifyServiceRequest(header, request, options) {
    return (0, service_auth_1.verifyEnvelope)(header, { ttlSec: 60, toleranceSec: 10, ...options,
        payload: payload(request, options.audience) });
}
/** Per-request signing hook for JSON/UTF-8 HTTP clients such as event-catalog. */
function createServiceRequestHeaders(options) {
    // Validate configuration at construction, before the first asynchronous poll.
    signServiceRequest({ method: 'GET', target: '/' }, options);
    return request => {
        const url = new URL(request.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.hash || url.username || url.password) {
            throw new Error('Service request requires an HTTP URL without credentials or fragment');
        }
        return { [service_auth_1.SERVICE_AUTH_HEADER]: signServiceRequest({ method: request.method,
                target: url.pathname + url.search, body: request.body }, options) };
    };
}
//# sourceMappingURL=http-service-auth.js.map