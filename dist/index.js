"use strict";
// @connorhoehn/service-runtime — platform service-runtime conventions.
//
// Bundles the cross-cutting primitives every service in the platform needs:
//   - service-auth: HMAC-SHA256 envelope for service-to-service auth
//   - observability-base: pino logger factory + JSON health-handler with
//     per-check timeout
//   - webhook-signature: HMAC-SHA256 helpers for inbound webhook
//     verification (used by pipeline webhook today; LVS / GitHub-style
//     webhooks in any future service)
//   - http-raw: tiny `writeJson` / `writeError` / `readJsonBody` helpers for
//     raw `http.createServer` consumers (no Express). Pairs with
//     `requireServiceAuthRawHttp`.
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.withRequestContextRawHttp = exports.requestContextMiddleware = exports.getUserId = exports.getCorrelationId = exports.runWithRequestContext = exports.getCurrentRequestContext = exports.ConfigValidationError = exports.loadConfig = exports.trace = exports.context = exports.createTracer = exports.withSpan = exports.drainHttpServer = exports.createShutdownManager = exports.createCorsMiddlewareExpress = exports.createCorsMiddleware = exports.JsonBodyTimeoutError = exports.JsonBodyParseError = exports.JsonBodyTooLargeError = exports.readJsonBody = exports.writeError = exports.writeJson = exports.requireJwtExpress = exports.JwtVerifyError = exports.requireJwt = exports.createJwtVerifier = exports.requireServiceAuthRawHttp = void 0;
__exportStar(require("./service-auth"), exports);
__exportStar(require("./observability-base"), exports);
__exportStar(require("./webhook-signature"), exports);
// --- Auth ---
var require_service_auth_raw_http_1 = require("./auth/require-service-auth-raw-http");
Object.defineProperty(exports, "requireServiceAuthRawHttp", { enumerable: true, get: function () { return require_service_auth_raw_http_1.requireServiceAuthRawHttp; } });
var verify_jwt_1 = require("./auth/verify-jwt");
Object.defineProperty(exports, "createJwtVerifier", { enumerable: true, get: function () { return verify_jwt_1.createJwtVerifier; } });
Object.defineProperty(exports, "requireJwt", { enumerable: true, get: function () { return verify_jwt_1.requireJwt; } });
Object.defineProperty(exports, "JwtVerifyError", { enumerable: true, get: function () { return verify_jwt_1.JwtVerifyError; } });
var express_jwt_1 = require("./auth/express-jwt");
Object.defineProperty(exports, "requireJwtExpress", { enumerable: true, get: function () { return express_jwt_1.requireJwtExpress; } });
// --- HTTP ---
var write_json_1 = require("./http-raw/write-json");
Object.defineProperty(exports, "writeJson", { enumerable: true, get: function () { return write_json_1.writeJson; } });
Object.defineProperty(exports, "writeError", { enumerable: true, get: function () { return write_json_1.writeError; } });
var read_json_body_1 = require("./http-raw/read-json-body");
Object.defineProperty(exports, "readJsonBody", { enumerable: true, get: function () { return read_json_body_1.readJsonBody; } });
var errors_1 = require("./http-raw/errors");
Object.defineProperty(exports, "JsonBodyTooLargeError", { enumerable: true, get: function () { return errors_1.JsonBodyTooLargeError; } });
Object.defineProperty(exports, "JsonBodyParseError", { enumerable: true, get: function () { return errors_1.JsonBodyParseError; } });
Object.defineProperty(exports, "JsonBodyTimeoutError", { enumerable: true, get: function () { return errors_1.JsonBodyTimeoutError; } });
var cors_1 = require("./http/cors");
Object.defineProperty(exports, "createCorsMiddleware", { enumerable: true, get: function () { return cors_1.createCorsMiddleware; } });
var express_cors_1 = require("./http/express-cors");
Object.defineProperty(exports, "createCorsMiddlewareExpress", { enumerable: true, get: function () { return express_cors_1.createCorsMiddlewareExpress; } });
// --- Lifecycle ---
var graceful_shutdown_1 = require("./lifecycle/graceful-shutdown");
Object.defineProperty(exports, "createShutdownManager", { enumerable: true, get: function () { return graceful_shutdown_1.createShutdownManager; } });
Object.defineProperty(exports, "drainHttpServer", { enumerable: true, get: function () { return graceful_shutdown_1.drainHttpServer; } });
// --- Observability ---
var span_1 = require("./observability/span");
Object.defineProperty(exports, "withSpan", { enumerable: true, get: function () { return span_1.withSpan; } });
Object.defineProperty(exports, "createTracer", { enumerable: true, get: function () { return span_1.createTracer; } });
Object.defineProperty(exports, "context", { enumerable: true, get: function () { return span_1.context; } });
Object.defineProperty(exports, "trace", { enumerable: true, get: function () { return span_1.trace; } });
// --- Config ---
var load_config_1 = require("./config/load-config");
Object.defineProperty(exports, "loadConfig", { enumerable: true, get: function () { return load_config_1.loadConfig; } });
Object.defineProperty(exports, "ConfigValidationError", { enumerable: true, get: function () { return load_config_1.ConfigValidationError; } });
// --- Request Context ---
var request_context_1 = require("./context/request-context");
Object.defineProperty(exports, "getCurrentRequestContext", { enumerable: true, get: function () { return request_context_1.getCurrentRequestContext; } });
Object.defineProperty(exports, "runWithRequestContext", { enumerable: true, get: function () { return request_context_1.runWithRequestContext; } });
Object.defineProperty(exports, "getCorrelationId", { enumerable: true, get: function () { return request_context_1.getCorrelationId; } });
Object.defineProperty(exports, "getUserId", { enumerable: true, get: function () { return request_context_1.getUserId; } });
Object.defineProperty(exports, "requestContextMiddleware", { enumerable: true, get: function () { return request_context_1.requestContextMiddleware; } });
Object.defineProperty(exports, "withRequestContextRawHttp", { enumerable: true, get: function () { return request_context_1.withRequestContextRawHttp; } });
//# sourceMappingURL=index.js.map