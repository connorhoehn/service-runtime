// src/http-raw/errors.ts
//
// Typed errors for `readJsonBody`. Discrete classes (rather than a single
// error w/ `code` field) so callers can `instanceof`-match the specific
// failure mode without string-matching `.message`. Pattern mirrors how
// node's own `http2` module surfaces its protocol errors as distinct
// classes — common Node idiom, no runtime cost.

export class JsonBodyTooLargeError extends Error {
  /** Cap (in bytes) the body exceeded. */
  public readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`request body exceeded ${maxBytes} bytes`);
    this.name = 'JsonBodyTooLargeError';
    this.maxBytes = maxBytes;
  }
}

export class JsonBodyParseError extends Error {
  /** Underlying SyntaxError from JSON.parse, exposed for diagnostics. */
  public readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'JsonBodyParseError';
    if (cause !== undefined) this.cause = cause;
  }
}

export class JsonBodyTimeoutError extends Error {
  /** Timeout (ms) that fired. */
  public readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`request body read timed out after ${timeoutMs}ms`);
    this.name = 'JsonBodyTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}
