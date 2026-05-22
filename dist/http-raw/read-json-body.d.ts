import type { IncomingMessage } from 'http';
export interface ReadJsonBodyOptions {
    /** Hard cap (bytes) on collected body. Default 1MB. */
    maxBytes?: number;
    /** Hard cap (ms) on total read time. Default 30 000. */
    timeoutMs?: number;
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
export declare function readJsonBody(req: IncomingMessage, opts?: ReadJsonBodyOptions): Promise<unknown>;
//# sourceMappingURL=read-json-body.d.ts.map