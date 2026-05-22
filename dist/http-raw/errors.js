"use strict";
// src/http-raw/errors.ts
//
// Typed errors for `readJsonBody`. Discrete classes (rather than a single
// error w/ `code` field) so callers can `instanceof`-match the specific
// failure mode without string-matching `.message`. Pattern mirrors how
// node's own `http2` module surfaces its protocol errors as distinct
// classes — common Node idiom, no runtime cost.
Object.defineProperty(exports, "__esModule", { value: true });
exports.JsonBodyTimeoutError = exports.JsonBodyParseError = exports.JsonBodyTooLargeError = void 0;
class JsonBodyTooLargeError extends Error {
    /** Cap (in bytes) the body exceeded. */
    maxBytes;
    constructor(maxBytes) {
        super(`request body exceeded ${maxBytes} bytes`);
        this.name = 'JsonBodyTooLargeError';
        this.maxBytes = maxBytes;
    }
}
exports.JsonBodyTooLargeError = JsonBodyTooLargeError;
class JsonBodyParseError extends Error {
    /** Underlying SyntaxError from JSON.parse, exposed for diagnostics. */
    cause;
    constructor(message, cause) {
        super(message);
        this.name = 'JsonBodyParseError';
        if (cause !== undefined)
            this.cause = cause;
    }
}
exports.JsonBodyParseError = JsonBodyParseError;
class JsonBodyTimeoutError extends Error {
    /** Timeout (ms) that fired. */
    timeoutMs;
    constructor(timeoutMs) {
        super(`request body read timed out after ${timeoutMs}ms`);
        this.name = 'JsonBodyTimeoutError';
        this.timeoutMs = timeoutMs;
    }
}
exports.JsonBodyTimeoutError = JsonBodyTimeoutError;
//# sourceMappingURL=errors.js.map