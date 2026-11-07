"use strict";
// @connorhoehn/service-runtime/raw-http
//
// Helpers for services that use Node's built-in `http.createServer` (no
// Express). Subpath entry point introduced in v0.3.0 so consumers can avoid
// pulling Express types/runtime in via the root barrel.
//
// Compat: these names are still re-exported from the root barrel until
// v0.4.0. Prefer this entry point for new code.
Object.defineProperty(exports, "__esModule", { value: true });
exports.JsonBodyTimeoutError = exports.JsonBodyParseError = exports.JsonBodyTooLargeError = exports.readRawBody = exports.readJsonBody = exports.writeError = exports.writeJson = exports.createCorsMiddleware = exports.withRequestContextRawHttp = exports.requireServiceAuthRawHttp = exports.requireJwt = void 0;
// --- Auth ---
var verify_jwt_1 = require("../auth/verify-jwt");
Object.defineProperty(exports, "requireJwt", { enumerable: true, get: function () { return verify_jwt_1.requireJwt; } });
var require_service_auth_raw_http_1 = require("../auth/require-service-auth-raw-http");
Object.defineProperty(exports, "requireServiceAuthRawHttp", { enumerable: true, get: function () { return require_service_auth_raw_http_1.requireServiceAuthRawHttp; } });
// --- Request context ---
var request_context_1 = require("../context/request-context");
Object.defineProperty(exports, "withRequestContextRawHttp", { enumerable: true, get: function () { return request_context_1.withRequestContextRawHttp; } });
// --- CORS ---
var cors_1 = require("../http/cors");
Object.defineProperty(exports, "createCorsMiddleware", { enumerable: true, get: function () { return cors_1.createCorsMiddleware; } });
// --- JSON body helpers ---
var write_json_1 = require("../http-raw/write-json");
Object.defineProperty(exports, "writeJson", { enumerable: true, get: function () { return write_json_1.writeJson; } });
Object.defineProperty(exports, "writeError", { enumerable: true, get: function () { return write_json_1.writeError; } });
var read_json_body_1 = require("../http-raw/read-json-body");
Object.defineProperty(exports, "readJsonBody", { enumerable: true, get: function () { return read_json_body_1.readJsonBody; } });
Object.defineProperty(exports, "readRawBody", { enumerable: true, get: function () { return read_json_body_1.readRawBody; } });
var errors_1 = require("../http-raw/errors");
Object.defineProperty(exports, "JsonBodyTooLargeError", { enumerable: true, get: function () { return errors_1.JsonBodyTooLargeError; } });
Object.defineProperty(exports, "JsonBodyParseError", { enumerable: true, get: function () { return errors_1.JsonBodyParseError; } });
Object.defineProperty(exports, "JsonBodyTimeoutError", { enumerable: true, get: function () { return errors_1.JsonBodyTimeoutError; } });
//# sourceMappingURL=index.js.map