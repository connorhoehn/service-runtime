import type { ServerResponse } from 'http';
export interface WriteJsonOptions {
    /** Extra headers to merge with the default `Content-Type`. Caller wins. */
    headers?: Record<string, string>;
}
/**
 * Write a JSON response with `statusCode` + optional headers. Sets
 * `Content-Type: application/json; charset=utf-8` unless the caller passes
 * their own. Idempotent: silent no-op if `res.writableEnded`.
 */
export declare function writeJson(res: ServerResponse, statusCode: number, body: unknown, opts?: WriteJsonOptions): void;
export interface WriteErrorOptions {
    /** Machine-readable error code (e.g. 'AUTH_FAILED'). */
    code?: string;
    /** Optional details object surfaced under `details`. */
    details?: unknown;
    /** Extra headers, same shape as `writeJson`. */
    headers?: Record<string, string>;
}
/**
 * Convenience around `writeJson` for the common `{ error, code?, details? }`
 * shape. Equivalent to:
 *
 *   writeJson(res, status, { error, ...(code && { code }), ...(details !== undefined && { details }) }, { headers })
 *
 * but spelled out so call sites stay readable.
 */
export declare function writeError(res: ServerResponse, statusCode: number, error: string, opts?: WriteErrorOptions): void;
//# sourceMappingURL=write-json.d.ts.map