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
//
// v0.3.0 introduced two subpath entry points:
//   - `@connorhoehn/service-runtime/express`  → Express-coupled middleware
//   - `@connorhoehn/service-runtime/raw-http` → raw `http.createServer` helpers
//
// Prefer the subpath imports for new code. The root re-exports below remain
// for one minor release as a compat shim.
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
exports.JsonBodyTimeoutError = exports.JsonBodyParseError = exports.JsonBodyTooLargeError = exports.readRawBody = exports.readJsonBody = exports.writeError = exports.writeJson = exports.createCorsMiddleware = exports.withRequestContextRawHttp = exports.requireServiceAuthRawHttp = exports.requireJwt = exports.createCorsMiddlewareExpress = exports.requireJwtExpress = exports.requestContextMiddleware = exports.JwtVerifyError = exports.createJwtVerifier = exports.getUserId = exports.getCorrelationId = exports.runWithRequestContext = exports.getCurrentRequestContext = exports.resetInsecureDevModeAnnouncement = exports.announceInsecureDevMode = exports.assertDevShortcutAllowed = exports.insecureDevMode = exports.INSECURE_DEV_FLAG = exports.ConfigValidationError = exports.loadConfig = exports.trace = exports.context = exports.createTracer = exports.withSpan = exports.drainHttpServer = exports.createShutdownManager = void 0;
__exportStar(require("./service-auth"), exports);
__exportStar(require("./http-service-auth"), exports);
__exportStar(require("./observability-base"), exports);
__exportStar(require("./webhook-signature"), exports);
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
var insecure_dev_mode_1 = require("./config/insecure-dev-mode");
Object.defineProperty(exports, "INSECURE_DEV_FLAG", { enumerable: true, get: function () { return insecure_dev_mode_1.INSECURE_DEV_FLAG; } });
Object.defineProperty(exports, "insecureDevMode", { enumerable: true, get: function () { return insecure_dev_mode_1.insecureDevMode; } });
Object.defineProperty(exports, "assertDevShortcutAllowed", { enumerable: true, get: function () { return insecure_dev_mode_1.assertDevShortcutAllowed; } });
Object.defineProperty(exports, "announceInsecureDevMode", { enumerable: true, get: function () { return insecure_dev_mode_1.announceInsecureDevMode; } });
Object.defineProperty(exports, "resetInsecureDevModeAnnouncement", { enumerable: true, get: function () { return insecure_dev_mode_1.resetInsecureDevModeAnnouncement; } });
// --- Request Context (non-middleware helpers; stay on root) ---
var request_context_1 = require("./context/request-context");
Object.defineProperty(exports, "getCurrentRequestContext", { enumerable: true, get: function () { return request_context_1.getCurrentRequestContext; } });
Object.defineProperty(exports, "runWithRequestContext", { enumerable: true, get: function () { return request_context_1.runWithRequestContext; } });
Object.defineProperty(exports, "getCorrelationId", { enumerable: true, get: function () { return request_context_1.getCorrelationId; } });
Object.defineProperty(exports, "getUserId", { enumerable: true, get: function () { return request_context_1.getUserId; } });
// --- JWT verifier core (stay on root; not Express- or raw-http-specific) ---
var verify_jwt_1 = require("./auth/verify-jwt");
Object.defineProperty(exports, "createJwtVerifier", { enumerable: true, get: function () { return verify_jwt_1.createJwtVerifier; } });
Object.defineProperty(exports, "JwtVerifyError", { enumerable: true, get: function () { return verify_jwt_1.JwtVerifyError; } });
// =============================================================================
// COMPAT: retained for compatibility. Import from ./express or ./raw-http.
//
// Each re-export below is marked @deprecated. Consumers should migrate to the
// subpath entry points (`@connorhoehn/service-runtime/express` or
// `@connorhoehn/service-runtime/raw-http`) when migrating imports.
// =============================================================================
// --- COMPAT: Express middleware (moved to ./express in v0.3.0) ---
/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
var request_context_2 = require("./context/request-context");
Object.defineProperty(exports, "requestContextMiddleware", { enumerable: true, get: function () { return request_context_2.requestContextMiddleware; } });
/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
var express_jwt_1 = require("./auth/express-jwt");
Object.defineProperty(exports, "requireJwtExpress", { enumerable: true, get: function () { return express_jwt_1.requireJwtExpress; } });
/** @deprecated Import from `@connorhoehn/service-runtime/express`. Legacy alias retained. */
var express_cors_1 = require("./http/express-cors");
Object.defineProperty(exports, "createCorsMiddlewareExpress", { enumerable: true, get: function () { return express_cors_1.createCorsMiddlewareExpress; } });
// --- COMPAT: raw-http helpers (moved to ./raw-http in v0.3.0) ---
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var verify_jwt_2 = require("./auth/verify-jwt");
Object.defineProperty(exports, "requireJwt", { enumerable: true, get: function () { return verify_jwt_2.requireJwt; } });
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var require_service_auth_raw_http_1 = require("./auth/require-service-auth-raw-http");
Object.defineProperty(exports, "requireServiceAuthRawHttp", { enumerable: true, get: function () { return require_service_auth_raw_http_1.requireServiceAuthRawHttp; } });
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var request_context_3 = require("./context/request-context");
Object.defineProperty(exports, "withRequestContextRawHttp", { enumerable: true, get: function () { return request_context_3.withRequestContextRawHttp; } });
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var cors_1 = require("./http/cors");
Object.defineProperty(exports, "createCorsMiddleware", { enumerable: true, get: function () { return cors_1.createCorsMiddleware; } });
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var write_json_1 = require("./http-raw/write-json");
Object.defineProperty(exports, "writeJson", { enumerable: true, get: function () { return write_json_1.writeJson; } });
Object.defineProperty(exports, "writeError", { enumerable: true, get: function () { return write_json_1.writeError; } });
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var read_json_body_1 = require("./http-raw/read-json-body");
Object.defineProperty(exports, "readJsonBody", { enumerable: true, get: function () { return read_json_body_1.readJsonBody; } });
Object.defineProperty(exports, "readRawBody", { enumerable: true, get: function () { return read_json_body_1.readRawBody; } });
/** @deprecated Import from `@connorhoehn/service-runtime/raw-http`. Legacy alias retained. */
var errors_1 = require("./http-raw/errors");
Object.defineProperty(exports, "JsonBodyTooLargeError", { enumerable: true, get: function () { return errors_1.JsonBodyTooLargeError; } });
Object.defineProperty(exports, "JsonBodyParseError", { enumerable: true, get: function () { return errors_1.JsonBodyParseError; } });
Object.defineProperty(exports, "JsonBodyTimeoutError", { enumerable: true, get: function () { return errors_1.JsonBodyTimeoutError; } });
__exportStar(require("./capabilities"), exports);
//# sourceMappingURL=index.js.map