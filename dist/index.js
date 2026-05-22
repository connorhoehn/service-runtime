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
exports.JsonBodyTimeoutError = exports.JsonBodyParseError = exports.JsonBodyTooLargeError = exports.readJsonBody = exports.writeError = exports.writeJson = exports.requireServiceAuthRawHttp = void 0;
__exportStar(require("./service-auth"), exports);
__exportStar(require("./observability-base"), exports);
__exportStar(require("./webhook-signature"), exports);
var require_service_auth_raw_http_1 = require("./auth/require-service-auth-raw-http");
Object.defineProperty(exports, "requireServiceAuthRawHttp", { enumerable: true, get: function () { return require_service_auth_raw_http_1.requireServiceAuthRawHttp; } });
var write_json_1 = require("./http-raw/write-json");
Object.defineProperty(exports, "writeJson", { enumerable: true, get: function () { return write_json_1.writeJson; } });
Object.defineProperty(exports, "writeError", { enumerable: true, get: function () { return write_json_1.writeError; } });
var read_json_body_1 = require("./http-raw/read-json-body");
Object.defineProperty(exports, "readJsonBody", { enumerable: true, get: function () { return read_json_body_1.readJsonBody; } });
var errors_1 = require("./http-raw/errors");
Object.defineProperty(exports, "JsonBodyTooLargeError", { enumerable: true, get: function () { return errors_1.JsonBodyTooLargeError; } });
Object.defineProperty(exports, "JsonBodyParseError", { enumerable: true, get: function () { return errors_1.JsonBodyParseError; } });
Object.defineProperty(exports, "JsonBodyTimeoutError", { enumerable: true, get: function () { return errors_1.JsonBodyTimeoutError; } });
//# sourceMappingURL=index.js.map